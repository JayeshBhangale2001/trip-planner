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
export interface DependencyNode {
  id: string;
  label: string;
  kind: 'property' | 'formula' | 'column' | 'rollup' | 'dataset' | 'rule' | 'action' | 'input';
  path?: string;
  block?: string;
  column?: string;
  expression?: string;
  dependencies: string[];
  references: { name: string; id?: string; position: number }[];
  issues: string[];
  inspection?: FormulaInspection;
  value?: FormulaValue;
  valueType?: string;
  valueError?: string;
}
export interface DependencyReport {
  version: 1;
  nodes: DependencyNode[];
  cycles: string[][];
  clock: { used: boolean; refresh: 'minute'; policy: string };
  limits: { maxNodes: number; maxSourceCharacters: number };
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
    scope: { db?: string; row?: string; fields?: Map<string, string>; inputScope?: string },
  ): string | undefined {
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
  const inspect = (node: DependencyNode, scope: Parameters<typeof resolve>[1] = {}): void => {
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
      if (!id) node.issues.push('Missing reference: ' + ref.name);
      else if (!node.dependencies.includes(id)) node.dependencies.push(id);
      return { ...ref, ...(id ? { id } : {}) };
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
  return {
    version: 1,
    nodes: [...nodes.values()],
    cycles,
    clock: {
      used: [...nodes.values()].some((n) => n.inspection?.clock),
      refresh: 'minute',
      policy:
        'Clock-based page formulas refresh on UTC minute boundaries; query/preview results use the request snapshot.',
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
