import {
  formula,
  formulaClockNow,
  inspectFormula,
  FORMULA_FUNCTIONS,
  type FormulaValue,
  type FormulaInspection,
} from './formula';
import {
  documentDataContext,
  evaluateDocument,
  type ConnectedDocument,
  type RichNode,
  type DocumentBlock,
} from './connected-document';
import { databaseEvaluator, type Database, type DbProperty } from './database';
import { parseComponentTemplate, type TemplateNode } from './component-template';
export type DependencyKind =
  | 'property'
  | 'formula'
  | 'column'
  | 'rollup'
  | 'dataset'
  | 'rule'
  | 'action'
  | 'input'
  | 'component';
export type ReferenceClass =
  | 'stored-property'
  | 'stored-field'
  | 'reference'
  | 'dynamic'
  | 'missing'
  | 'missing-runtime';
export interface DependencyNode {
  id: string;
  label: string;
  kind: DependencyKind;
  path?: string;
  block?: string;
  column?: string;
  expression?: string;
  dependencies: string[];
  references: { name: string; id?: string; position: number; classification?: ReferenceClass }[];
  issues: string[];
  inspection?: FormulaInspection;
  value?: FormulaValue;
  valueType?: string;
  valueError?: string;
  /** False for component versions no block currently runs. */
  active?: boolean;
  pinned?: boolean;
  explanation?: string;
}
export interface DependencySubscription {
  consumer: string;
  identity: string;
  dependencies: string[];
  clock: boolean;
}
export interface DependencyReport {
  version: 1;
  nodes: DependencyNode[];
  cycles: string[][];
  subscriptions: DependencySubscription[];
  clock: { used: boolean; refresh: 'minute'; policy: string };
  limits: { maxNodes: number; maxSourceCharacters: number };
}
export interface InvalidationChange {
  paths?: string[];
  ids?: string[];
  clock?: boolean;
}
export const formulaValueType = (value: FormulaValue): string =>
  value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value;
export function previewFormula(
  source: string,
  values: Record<string, FormulaValue> = {},
): { inspection: FormulaInspection; value?: FormulaValue; type?: string; error?: string } {
  const inspection = inspectFormula(source);
  if (!inspection.syntaxValid) return { inspection, error: inspection.error };
  try {
    const value = formula(source, {
      now: formulaClockNow(),
      property: (name) => {
        if (!Object.hasOwn(values, name)) throw Error('Unknown property: ' + name);
        return values[name]!;
      },
    });
    return { inspection, value, type: formulaValueType(value) };
  } catch (e) {
    return { inspection, error: (e as Error).message };
  }
}
/** Complete graph from the bounded AST, not the last executed/short-circuited branch. */
export function inspectDocumentDependencies(
  d: ConnectedDocument,
  databases: Record<string, Database>,
): DependencyReport {
  const nodes = new Map<string, DependencyNode>(),
    MAX = 5000;
  let characters = 0;
  const add = (node: DependencyNode): DependencyNode => {
    if (nodes.has(node.id)) return nodes.get(node.id)!;
    if (nodes.size >= MAX) throw Error('Dependency graph exceeds 5000 nodes.');
    nodes.set(node.id, node);
    return node;
  };
  const basic = (
    id: string,
    label: string,
    kind: DependencyNode['kind'],
    extra: Partial<DependencyNode> = {},
  ): DependencyNode =>
    add({ id, label, kind, dependencies: [], references: [], issues: [], ...extra });
  const pageFormula = new Map<string, DocumentBlock>(),
    pageProperties = new Map<string, string>(),
    blocks: DocumentBlock[] = [];
  const collect = (list: DocumentBlock[]) => {
    for (const b of list) {
      blocks.push(b);
      if (b.type === 'formula' && b.property) pageFormula.set(b.property, b);
      collect(b.children ?? []);
    }
  };
  collect(d.blocks);
  for (const [name, value] of Object.entries(d.properties)) {
    const id = 'property:' + d.id + ':' + name;
    pageProperties.set(name, id);
    basic(id, name, 'property', { value, valueType: formulaValueType(value) });
  }
  for (const b of pageFormula.values())
    basic('formula:' + d.id + ':' + b.id, b.property!, 'formula', {
      block: b.id,
      expression: b.expression ?? '',
    });
  const evaluate = databaseEvaluator((path) => databases[path] ?? null);
  const colId = (path: string, id: string) => 'column:' + path + ':' + id;
  for (const [path, db] of Object.entries(databases)) {
    basic('database:' + path, db.name, 'dataset', {
      path,
      value: db.rows.length,
      valueType: 'number',
    });
    for (const p of db.properties) {
      const row = db.rows[0],
        cell = row ? evaluate(path, db, row, p.id) : undefined;
      basic(
        colId(path, p.id),
        db.name + ' / ' + p.name,
        p.type === 'formula' ? 'formula' : p.type === 'rollup' ? 'rollup' : 'column',
        {
          path,
          column: p.id,
          expression: p.type === 'formula' ? (p.formula ?? '') : undefined,
          ...(cell?.error
            ? { valueError: cell.error }
            : cell
              ? { value: cell.value, valueType: formulaValueType(cell.value) }
              : { valueType: 'unknown' }),
        },
      );
    }
  }
  const inputs = (form: DocumentBlock | undefined, scope: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const b of form?.children ?? []) {
      if (b.type !== 'control') continue;
      const name = b.property ?? b.id,
        id = 'input:' + scope + ':' + b.id;
      out.set(name, id);
      basic(id, b.text || name, 'input', {
        block: b.id,
        valueType:
          b.control === 'number' || b.control === 'range'
            ? 'number'
            : b.control === 'checkbox'
              ? 'boolean'
              : ['records', 'multi-select'].includes(b.control ?? '')
                ? 'list'
                : 'string',
      });
    }
    return out;
  };
  const property = (db: Database | undefined, name: string, byId = true): DbProperty | undefined =>
    byId
      ? (db?.properties.find((p) => p.id === name) ?? db?.properties.find((p) => p.name === name))
      : db?.properties.find((p) => p.name === name);
  function resolve(
    name: string,
    scope: {
      db?: string;
      row?: string;
      fields?: Map<string, string>;
      inputScope?: string;
      props?: Map<string, string>;
    },
  ): string | undefined {
    if (scope.props?.has(name)) return scope.props.get(name);
    if (name.startsWith('Input.')) {
      const key = name.slice(6);
      if (scope.fields) return scope.fields.get(key);
      if (scope.inputScope)
        return basic('input:' + scope.inputScope + ':' + key, key, 'input', {
          valueType: 'unknown',
        }).id;
      return undefined;
    }
    if (name.startsWith('Row.')) {
      const path = scope.row ?? d.bindings['parent'];
      if (!path) return undefined;
      const key = name.slice(4);
      if (key === 'id')
        return basic('row-id:' + path, 'Record ID', 'input', { path, valueType: 'string' }).id;
      const p = property(databases[path], key);
      return p ? colId(path, p.id) : undefined;
    }
    if (scope.db) {
      const p = property(databases[scope.db], name, false);
      return p ? colId(scope.db, p.id) : undefined;
    }
    if (pageFormula.has(name)) return 'formula:' + d.id + ':' + pageFormula.get(name)!.id;
    if (pageProperties.has(name)) return pageProperties.get(name);
    for (const [alias, path] of Object.entries(d.bindings).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      if (!name.startsWith(alias + '.')) continue;
      const key = name.slice(alias.length + 1),
        db = databases[path];
      if (!db) return undefined;
      const p = db.properties.filter((p) => p.id === key || p.name === key).at(-1);
      return p ? colId(path, p.id) : key === 'Count' ? 'database:' + path : undefined;
    }
    return undefined;
  }
  const inspect = (
    node: DependencyNode,
    scope: Parameters<typeof resolve>[1] = {},
    missing: 'reference' | 'runtime' = 'reference',
  ): void => {
    if (node.expression === undefined) return;
    characters += node.expression.length;
    if (characters > 1_000_000) throw Error('Dependency expression budget exceeded.');
    const result = inspectFormula(node.expression);
    node.inspection = result;
    if (!result.syntaxValid) node.issues.push('Syntax: ' + result.error);
    for (const name of result.unknownFunctions) node.issues.push('Unknown function: ' + name);
    if (result.dynamicDependencies)
      node.issues.push(
        'Dynamic property name: full dependency set cannot be determined statically.',
      );
    node.references = result.dependencies.map((ref) => {
      const id = resolve(ref.name, scope);
      let classification: ReferenceClass;
      if (!id) {
        node.issues.push(
          (missing === 'runtime' ? 'Missing runtime input: ' : 'Missing reference: ') + ref.name,
        );
        classification = result.dynamicDependencies
          ? 'dynamic'
          : missing === 'runtime'
            ? 'missing-runtime'
            : 'missing';
      } else {
        if (!node.dependencies.includes(id)) node.dependencies.push(id);
        classification =
          id.startsWith('component-prop:') || id.startsWith('property:')
            ? 'stored-property'
            : id.startsWith('column:') ||
                id.startsWith('formula:') ||
                id.startsWith('rollup:') ||
                id.startsWith('database:')
              ? 'stored-field'
              : 'reference';
      }
      return { ...ref, ...(id ? { id } : {}), classification };
    });
  };
  for (const b of pageFormula.values()) inspect(nodes.get('formula:' + d.id + ':' + b.id)!);
  const childrenForms = new Map<string, DocumentBlock>();
  for (const f of blocks.filter((b) => b.type === 'form'))
    for (const c of f.children ?? []) childrenForms.set(c.id, f);
  for (const b of blocks) {
    const form = childrenForms.get(b.id),
      fields = form
        ? inputs(form, form.id)
        : b.type === 'control'
          ? inputs({ id: 'temporary', type: 'form', children: [b] }, b.id)
          : undefined;
    for (const key of ['visibleWhen', 'disabledWhen', 'validate', 'filter'] as const) {
      if (!b[key]) continue;
      const n = basic(
        'rule:' + b.id + ':' + key,
        (b.text || b.property || b.type) + ' / ' + key,
        'rule',
        { block: b.id, expression: b[key] },
      );
      inspect(n, {
        fields,
        row: key === 'filter' ? d.bindings[b.binding ?? ''] : d.bindings['parent'],
      });
    }
  }
  for (const b of blocks) {
    const rich = (n: RichNode) => {
      if (n.type === 'inlineFormula') {
        const id = String(n.attrs?.['id'] ?? ''),
          node = basic('inline:' + b.id + ':' + id, 'Inline formula', 'formula', {
            block: b.id,
            expression: String(n.attrs?.['expression'] ?? ''),
          });
        inspect(node);
        const preview = previewFormula(node.expression!, {
          ...documentDataContext(d, databases),
          ...Object.fromEntries(
            evaluateDocument(d, documentDataContext(d, databases))
              .filter((v) => !v.error)
              .map((v) => [v.name, v.value ?? null]),
          ),
        });
        node.value = preview.value;
        node.valueType = preview.type;
        node.valueError = preview.error;
      }
      for (const child of n.content ?? []) rich(child);
    };
    if (b.rich) rich(b.rich);
  }
  for (const action of d.actions) {
    const form = action.form ? blocks.find((b) => b.id === action.form) : undefined,
      fields = form ? inputs(form, form.id) : undefined;
    const expressions: [string, string][] = [];
    if (action.disabled) expressions.push(['disabled', action.disabled]);
    action.operations.forEach((op, index) => {
      if (op.kind === 'set-property' && op.expression)
        expressions.push([index + ':' + op.property, op.expression]);
      if (op.kind === 'create-row' || op.kind === 'update-row')
        for (const [id, source] of Object.entries(op.expressions ?? {}))
          expressions.push([index + ':' + id, source]);
    });
    for (const [key, source] of expressions) {
      const n = basic('action:' + action.id + ':' + key, action.label + ' / ' + key, 'action', {
        expression: source,
      });
      inspect(n, { fields, row: action.target, inputScope: action.id });
    }
  }
  for (const [path, db] of Object.entries(databases))
    for (const p of db.properties) {
      const node = nodes.get(colId(path, p.id))!;
      if (p.type === 'formula') inspect(node, { db: path });
      if (p.type === 'rollup') {
        const relation = db.properties.find((t) => t.id === p.relation && t.type === 'relation');
        if (!relation?.database) node.issues.push('Missing relation definition.');
        else {
          node.dependencies.push(colId(path, relation.id));
          if (!databases[relation.database])
            node.issues.push('Missing related database: ' + relation.database);
          else if (p.aggregate === 'count') node.dependencies.push('database:' + relation.database);
          else if (
            p.target &&
            databases[relation.database]!.properties.some((t) => t.id === p.target)
          )
            node.dependencies.push(colId(relation.database, p.target));
          else node.issues.push('Missing rollup target column.');
        }
      }
    }
  const values = evaluateDocument(d, documentDataContext(d, databases));
  for (const value of values) {
    const b = pageFormula.get(value.name);
    if (!b) continue;
    const node = nodes.get('formula:' + d.id + ':' + b.id)!;
    if (value.error) node.valueError = value.error;
    else {
      node.value = value.value;
      node.valueType = formulaValueType(value.value ?? null);
    }
  }
  const pageValues: Record<string, FormulaValue> = {
    ...documentDataContext(d, databases),
    ...Object.fromEntries(
      values.filter((v) => !v.error).map((v) => [v.name, v.value ?? null]),
    ),
  };
  const activeVersions = new Set<string>();
  const walkTemplate = (list: TemplateNode[], visit: (node: TemplateNode) => void) => {
    for (const node of list) {
      visit(node);
      if (node.children) walkTemplate(node.children, visit);
    }
  };
  for (const b of blocks) {
    if (b.type !== 'component' || !b.component) continue;
    const def = d.components.find((c) => c.id === b.component);
    if (!def) {
      basic('component-missing:' + b.id, b.component, 'component', {
        block: b.id,
        active: true,
        issues: ['Missing component definition.'],
      });
      continue;
    }
    const pinned = typeof b.componentVersion === 'number' && b.componentVersion !== def.version;
    const version = pinned ? b.componentVersion! : def.version;
    const source = pinned
      ? def.previous?.find((v) => v.version === version)?.source
      : def.source;
    const catalogId = 'component:' + def.id + ':v' + version;
    activeVersions.add(catalogId);
    const catalog = basic(catalogId, def.name + ' v' + version, 'component', {
      block: b.id,
      active: true,
      pinned,
    });
    if (!source) {
      catalog.issues.push('Pinned component version is missing.');
      continue;
    }
    const props = new Map<string, string>();
    for (const [key, stored] of Object.entries(b.props ?? {})) {
      const id = 'component-prop:' + b.id + ':' + key;
      props.set(key, id);
      basic(id, def.name + ' / ' + key, 'input', {
        block: b.id,
        active: true,
        value: stored,
        valueType: formulaValueType(stored),
      });
    }
    let tree: TemplateNode[];
    try {
      tree = parseComponentTemplate(source);
    } catch (e) {
      catalog.issues.push('Component syntax: ' + (e as Error).message);
      continue;
    }
    let index = 0;
    const previewValues = { ...pageValues, ...(b.props ?? {}) };
    walkTemplate(tree, (template) => {
      const expression =
        template.expression ??
        (template.tag === 'Value' && template.attrs?.['property']
          ? 'prop(' + JSON.stringify(template.attrs['property']) + ')'
          : undefined);
      if (!expression) return;
      const node = basic(
        'component-expr:' + b.id + ':' + index,
        def.name + ' / expression ' + (index + 1),
        'formula',
        { block: b.id, expression, active: true, pinned },
      );
      index++;
      inspect(node, { props }, 'runtime');
      const preview = previewFormula(expression, previewValues);
      node.value = preview.value;
      node.valueType = preview.type;
      node.valueError = preview.error;
    });
  }
  for (const def of d.components) {
    const versions = [def.version, ...(def.previous ?? []).map((v) => v.version)];
    for (const version of versions) {
      const id = 'component:' + def.id + ':v' + version;
      if (activeVersions.has(id)) continue;
      basic(id, def.name + ' v' + version, 'component', {
        active: false,
        issues: ['Inactive component version. Expressions are not active dependencies.'],
      });
    }
  }
  const cycles: string[][] = [],
    seenCycles = new Set<string>(),
    state = new Map<string, number>();
  for (const root of nodes.keys()) {
    if (state.get(root)) continue;
    const stack: { id: string; next: number }[] = [{ id: root, next: 0 }],
      path: string[] = [],
      active = new Map<string, number>();
    while (stack.length) {
      const frame = stack[stack.length - 1]!;
      if (!state.get(frame.id)) {
        state.set(frame.id, 1);
        active.set(frame.id, path.length);
        path.push(frame.id);
      }
      const deps = nodes.get(frame.id)!.dependencies;
      if (frame.next >= deps.length) {
        state.set(frame.id, 2);
        active.delete(frame.id);
        path.pop();
        stack.pop();
        continue;
      }
      const next = deps[frame.next++]!;
      if (!nodes.has(next)) continue;
      if (state.get(next) === 1) {
        const cycle = path.slice(active.get(next) ?? 0).concat(next),
          key = [...new Set(cycle)].sort().join('|');
        if (!seenCycles.has(key)) {
          seenCycles.add(key);
          cycles.push(cycle);
        }
        continue;
      }
      if (!state.get(next)) stack.push({ id: next, next: 0 });
    }
  }
  for (const cycle of cycles)
    for (const id of new Set(cycle)) nodes.get(id)!.issues.push('Circular dependency.');
  for (const node of nodes.values()) node.explanation = explainDependency(node, nodes);
  const subscriptions: DependencySubscription[] = [];
  for (const node of nodes.values()) {
    if (node.expression === undefined || node.active === false) continue;
    subscriptions.push({
      consumer: node.id,
      dependencies: [...node.dependencies],
      clock: !!node.inspection?.clock,
      identity: dependencyIdentity(node.dependencies, !!node.inspection?.clock),
    });
  }
  return {
    version: 1,
    nodes: [...nodes.values()],
    cycles,
    subscriptions,
    clock: {
      used: [...nodes.values()].some((n) => n.inspection?.clock),
      refresh: 'minute',
      policy:
        'Clock-based formulas refresh on UTC minute boundaries and do not write the document. Other subscriptions recompute only when a dependency identity or its stored value changes.',
    },
    limits: { maxNodes: MAX, maxSourceCharacters: 1_000_000 },
  };
}
export function formulaCompletions(
  d: ConnectedDocument,
  databases: Record<string, Database>,
): { label: string; insert: string; kind: 'property' | 'function' }[] {
  const names = new Set([
    ...Object.keys(d.properties),
    ...evaluateDocument(d, documentDataContext(d, databases)).map((v) => v.name),
  ]);
  for (const [alias, path] of Object.entries(d.bindings)) {
    names.add(alias + '.Count');
    const db = databases[path];
    for (const p of db?.properties ?? []) {
      names.add(alias + '.' + p.id);
      names.add(alias + '.' + p.name);
      if (alias === 'parent') {
        names.add('Row.' + p.id);
        names.add('Row.' + p.name);
      }
    }
  }
  const walk = (list: DocumentBlock[]) => {
    for (const b of list) {
      if (b.type === 'form')
        for (const c of b.children ?? [])
          if (c.type === 'control') names.add('Input.' + (c.property ?? c.id));
      walk(b.children ?? []);
    }
  };
  walk(d.blocks);
  return [
    ...[...names]
      .sort()
      .map((name) => ({
        label: name,
        insert: 'prop(' + JSON.stringify(name) + ')',
        kind: 'property' as const,
      })),
    ...FORMULA_FUNCTIONS.map((name) => ({
      label: name + '()',
      insert: name + '(',
      kind: 'function' as const,
    })),
  ];
}

export function dependencyIdentity(dependencies: string[], clock: boolean): string {
  return [...dependencies].sort().join('\n') + (clock ? '\nclock:utc-minute' : '');
}
export function dependencyInputStamp(node: DependencyNode): string {
  const stored =
    !node.expression &&
    (node.kind === 'property' || node.kind === 'input' || node.kind === 'column')
      ? (node.value ?? null)
      : null;
  return JSON.stringify({
    expression: node.expression ?? null,
    stored,
    active: node.active !== false,
  });
}
function problemReaches(
  id: string,
  nodes: Map<string, DependencyNode>,
  seen: Set<string>,
): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  const node = nodes.get(id);
  if (!node) return true;
  if (node.issues.length || node.valueError) return true;
  return node.dependencies.some((next) => problemReaches(next, nodes, seen));
}
export function explainDependency(
  node: DependencyNode,
  nodes: Map<string, DependencyNode>,
): string {
  if (node.issues.length)
    return node.issues.join(' ') + (node.value !== undefined ? ' Stored values are unchanged.' : '');
  if (node.valueError) return 'No current value: ' + node.valueError;
  const stale = node.dependencies.filter((id) => problemReaches(id, nodes, new Set([node.id])));
  if (stale.length)
    return (
      'Stale: ' +
      stale
        .map((id) => {
          const dep = nodes.get(id);
          return dep
            ? dep.label + ' (' + (dep.valueError || dep.issues[0] || 'upstream problem') + ')'
            : id;
        })
        .join('; ') +
      '.'
    );
  if (node.inspection?.clock)
    return 'Current for this UTC minute. Clock refresh does not write the document.';
  if (node.inspection?.dynamicDependencies)
    return 'Dynamic reference: the full dependency set is known only when the expression runs.';
  if (node.value !== undefined || node.kind === 'property' || node.kind === 'input') return 'Current.';
  return 'No preview value.';
}
/** Consumers whose dependency identities, stored inputs, bound files or the minute clock changed. */
export function affectedConsumers(report: DependencyReport, changed: InvalidationChange): string[] {
  const byId = new Map(report.nodes.map((node) => [node.id, node]));
  const dirty = new Set<string>(changed.ids ?? []);
  const paths = new Set(changed.paths ?? []);
  for (const node of report.nodes) {
    if (node.active === false) continue;
    if (node.path && paths.has(node.path)) dirty.add(node.id);
  }
  const seen = new Set<string>();
  const affected: string[] = [];
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const sub of report.subscriptions) {
      if (seen.has(sub.consumer) || byId.get(sub.consumer)?.active === false) continue;
      const hit =
        (!!changed.clock && sub.clock) ||
        dirty.has(sub.consumer) ||
        sub.dependencies.some((id) => dirty.has(id) || seen.has(id));
      if (!hit) continue;
      seen.add(sub.consumer);
      dirty.add(sub.consumer);
      affected.push(sub.consumer);
      progressed = true;
    }
  }
  return affected;
}
export const columnFocusKey = 'mindspace-column-focus';
export function requestColumnFocus(path: string, column: string): void {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(columnFocusKey, JSON.stringify({ path, column }));
}
export function takeColumnFocus(path: string): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  const raw = sessionStorage.getItem(columnFocusKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { path?: unknown; column?: unknown };
    if (parsed.path !== path || typeof parsed.column !== 'string' || !parsed.column) return null;
    sessionStorage.removeItem(columnFocusKey);
    return parsed.column;
  } catch {
    sessionStorage.removeItem(columnFocusKey);
    return null;
  }
}
/** Inspect a database with its related sources using the same graph engine as native pages. */
export function inspectDatabaseDependencies(
  path: string,
  databases: Record<string, Database>,
): DependencyReport {
  if (!databases[path]) throw Error('Database not found: ' + path);
  return inspectDocumentDependencies(
    {
      version: 1,
      kind: 'mindspace-document',
      id: 'database-inspector',
      title: databases[path]!.name,
      properties: {},
      blocks: [],
      bindings: { source: path },
      actions: [],
      components: [],
    },
    databases,
  );
}
