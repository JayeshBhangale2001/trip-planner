import { describe, it, expect, vi, afterEach } from 'vitest';
import { inspectFormula, parseFormula, formula, formulaClockNow } from './formula';
import {
  inspectDocumentDependencies,
  inspectDatabaseDependencies,
  previewFormula,
  formulaCompletions,
  affectedConsumers,
  dependencyIdentity,
} from './formula-diagnostics';
import { newDocument, serializeDocument, evaluateDocument } from './connected-document';
import { newDatabase, newRow, serializeDatabase } from './database';
function setup() {
  const d = newDocument('Diagnostics'),
    db = newDatabase('Orders');
  db.properties.push(
    { id: 'price', name: 'Price', type: 'number' },
    { id: 'total', name: 'Total', type: 'formula', formula: 'prop("Price") * 2' },
  );
  const row = newRow(db);
  row.values['price'] = 10;
  db.rows.push(row);
  d.properties = { Tax: 2, Flag: true };
  d.bindings = { orders: 'Orders.database.json' };
  d.blocks = [
    {
      id: 'subtotal',
      type: 'formula',
      property: 'Subtotal',
      expression: 'sum(prop("orders.total"))',
    },
    {
      id: 'grand',
      type: 'formula',
      property: 'Grand',
      expression: 'prop("Subtotal") + prop("Tax")',
    },
  ];
  return { d, db, databases: { 'Orders.database.json': db } };
}
afterEach(() => vi.useRealTimers());
describe('shared AST inspection', () => {
  it('collects both branches including short circuit and ignores quoted formula-looking text', () => {
    const a = inspectFormula('if(false, prop("Hidden"), "prop(\\\"Fake\\\")") + prop("Shown")');
    expect(a.syntaxValid).toBe(true);
    expect(a.dependencies.map((d) => d.name)).toEqual(['Hidden', 'Shown']);
    expect(inspectFormula('false and prop("Skipped")').dependencies[0]?.name).toBe('Skipped');
  });
  it('flags dynamic references without inventing a dependency', () => {
    const a = inspectFormula('prop(concat("A",prop("Suffix")))');
    expect(a.dynamicDependencies).toBe(true);
    expect(a.dependencies.map((d) => d.name)).toEqual(['Suffix']);
  });
  it('retains original source offsets after equals and whitespace', () => {
    const source = '  = prop("Price") + )',
      a = inspectFormula(source);
    expect(a.syntaxValid).toBe(false);
    expect(a.position).toBe(source.lastIndexOf(')'));
    expect(inspectFormula('  = prop("Price")').dependencies[0]?.position).toBe(4);
  });
  it('reports unknown calls and clock use from all branches', () => {
    const a = inspectFormula('if(false, mystery(now()), today())');
    expect(a.unknownFunctions).toEqual(['mystery']);
    expect(a.clock).toBe(true);
  });
  it('preserves evaluator precedence, lists, lambdas and explicit precise clocks', () => {
    expect(formula('2 + 3 * 4', { property: () => null })).toBe(14);
    expect(formula('map([1,2], current * 2)', { property: () => null })).toEqual([2, 4]);
    expect(
      formula('formatDate(now(),"HH:mm")', {
        property: () => null,
        now: new Date('2026-01-01T03:25:42Z'),
      }),
    ).toBe('03:25');
    expect(parseFormula('true ? 1 : 0').kind).toBe('call');
  });
  for (const source of [
    '',
    'prop("unterminated',
    'process.exit()',
    '('.repeat(45) + '1' + ')'.repeat(45),
    '1+'.repeat(1000) + '1',
  ])
    it('bounds invalid or oversized input ' + source.slice(0, 24), () =>
      expect(inspectFormula(source).syntaxValid).toBe(false),
    );
  it('previews actual values and typed errors without coercing missing properties', () => {
    expect(previewFormula('prop("A")+1', { A: 2 })).toMatchObject({ value: 3, type: 'number' });
    expect(previewFormula('prop("Missing")')).toMatchObject({ error: 'Unknown property: Missing' });
    expect(previewFormula('1/0').error).toBeTruthy();
  });
});
describe('dependency graph', () => {
  it('links page formulas through bound calculated columns and records typed previews without mutations', () => {
    const { d, db, databases } = setup(),
      before = [serializeDocument(d), serializeDatabase(db)],
      g = inspectDocumentDependencies(d, databases),
      grand = g.nodes.find((n) => n.label === 'Grand')!,
      subtotal = g.nodes.find((n) => n.label === 'Subtotal')!,
      total = g.nodes.find((n) => n.column === 'total')!;
    expect(grand.dependencies).toContain(subtotal.id);
    expect(subtotal.dependencies).toContain(total.id);
    expect(total.dependencies).toContain('column:Orders.database.json:price');
    expect(grand).toMatchObject({ value: 22, valueType: 'number' });
    expect([serializeDocument(d), serializeDatabase(db)]).toEqual(before);
  });
  it('finds missing fields in unexecuted branches while retaining successful runtime previews', () => {
    const { d, databases } = setup();
    d.blocks[0]!.expression = 'if(true,5,prop("Gone"))';
    const node = inspectDocumentDependencies(d, databases).nodes.find(
      (n) => n.label === 'Subtotal',
    )!;
    expect(node.issues).toContain('Missing reference: Gone');
    expect(node.value).toBe(5);
  });
  it('detects page cycles and database cycles with traversable paths', () => {
    const { d, db, databases } = setup();
    d.blocks[0]!.expression = 'prop("Grand")';
    db.properties.push(
      { id: 'a', name: 'A', type: 'formula', formula: 'prop("B")' },
      { id: 'b', name: 'B', type: 'formula', formula: 'prop("A")' },
    );
    const g = inspectDocumentDependencies(d, databases);
    expect(g.cycles).toHaveLength(2);
    expect(g.cycles.every((c) => c[0] === c.at(-1))).toBe(true);
    expect(g.nodes.find((n) => n.label === 'Grand')!.issues).toContain('Circular dependency.');
  });
  it('includes conditional form inputs, validation and action expressions', () => {
    const { d, databases } = setup();
    d.blocks.push({
      id: 'form',
      type: 'form',
      children: [
        {
          id: 'field',
          type: 'control',
          property: 'Amount',
          control: 'number',
          validate: 'prop("Input.Amount") < prop("Tax")',
        },
      ],
    });
    d.actions = [
      {
        id: 'submit',
        label: 'Submit',
        form: 'form',
        operations: [{ kind: 'set-property', property: 'Tax', expression: 'prop("Input.Amount")' }],
      },
    ];
    const g = inspectDocumentDependencies(d, databases);
    expect(g.nodes.find((n) => n.kind === 'rule')!.dependencies).toContain('input:form:field');
    expect(g.nodes.find((n) => n.kind === 'action')!.dependencies).toContain('input:form:field');
  });
  it('connects rollup relation and target columns and reports missing targets', () => {
    const { d, db, databases } = setup();
    db.properties.push(
      { id: 'rel', name: 'Related', type: 'relation', database: 'Orders.database.json' },
      {
        id: 'rollup',
        name: 'Rollup',
        type: 'rollup',
        relation: 'rel',
        target: 'price',
        aggregate: 'sum',
      },
    );
    let g = inspectDocumentDependencies(d, databases);
    expect(g.nodes.find((n) => n.column === 'rollup')!.dependencies).toEqual([
      'column:Orders.database.json:rel',
      'column:Orders.database.json:price',
    ]);
    db.properties.find((p) => p.id === 'rollup')!.target = 'gone';
    g = inspectDocumentDependencies(d, databases);
    expect(g.nodes.find((n) => n.column === 'rollup')!.issues).toContain(
      'Missing rollup target column.',
    );
  });
  it('uses the same graph for database inspection', () => {
    const { databases } = setup();
    expect(
      inspectDatabaseDependencies('Orders.database.json', databases).nodes.find(
        (n) => n.column === 'total',
      )!.value,
    ).toBe(20);
    expect(() => inspectDatabaseDependencies('Gone', databases)).toThrow(/not found/);
  });
  it('does not fabricate row preview types for empty databases', () => {
    const { d, db, databases } = setup();
    db.rows = [];
    expect(
      inspectDocumentDependencies(d, databases).nodes.find((n) => n.column === 'total')!.valueType,
    ).toBe('unknown');
  });
  it('offers stable IDs, display names and named formulas', () => {
    const { d, databases } = setup();
    expect(formulaCompletions(d, databases).map((x) => x.label)).toEqual(
      expect.arrayContaining([
        'Subtotal',
        'Tax',
        'orders.Count',
        'orders.price',
        'orders.Price',
        'sum()',
      ]),
    );
  });
  it('inspects the active component version and keeps inactive expressions out of the graph', () => {
    const { d, databases } = setup();
    d.components = [
      {
        id: 'badge',
        version: 2,
        name: 'Badge',
        source: '<Card><Text>{prop("Price")}</Text></Card>',
        fallback: 'Unavailable',
        previous: [{ version: 1, source: '<Card><Text>{prop("Retired")}</Text></Card>' }],
      },
    ];
    d.blocks.push({
      id: 'badge',
      type: 'component',
      component: 'badge',
      props: { Guest: 'Ada' },
    });
    d.components[0]!.source = '<Card><Text>{prop("Guest")}</Text>{prop("MissingGuest")}</Card>';
    const g = inspectDocumentDependencies(d, databases);
    const active = g.nodes.find((n) => n.id === 'component-expr:badge:0')!;
    const missing = g.nodes.find((n) => n.id === 'component-expr:badge:1')!;
    expect(active.dependencies).toContain('component-prop:badge:Guest');
    expect(active.references.find((r) => r.name === 'Guest')?.classification).toBe(
      'stored-property',
    );
    expect(active.value).toBe('Ada');
    expect(missing.issues).toContain('Missing runtime input: MissingGuest');
    expect(missing.references.find((r) => r.name === 'MissingGuest')?.classification).toBe(
      'missing-runtime',
    );
    const inactive = g.nodes.find((n) => n.id === 'component:badge:v1')!;
    expect(inactive.active).toBe(false);
    expect(inactive.expression).toBeUndefined();
    expect(JSON.stringify(g)).not.toContain('Retired');
    expect(g.subscriptions.some((s) => s.consumer === inactive.id)).toBe(false);
  });
  it('invalidates multi-hop consumers by dependency identity and keeps the minute clock separate', () => {
    const { d, databases } = setup();
    const g = inspectDocumentDependencies(d, databases);
    const grand = g.nodes.find((n) => n.label === 'Grand')!;
    const subtotal = g.nodes.find((n) => n.label === 'Subtotal')!;
    const total = g.nodes.find((n) => n.column === 'total')!;
    const tax = g.nodes.find((n) => n.label === 'Tax')!;
    const fromOrders = affectedConsumers(g, { paths: ['Orders.database.json'] });
    expect(fromOrders).toEqual(expect.arrayContaining([total.id, subtotal.id, grand.id]));
    const fromTax = affectedConsumers(g, { ids: [tax.id] });
    expect(fromTax).toContain(grand.id);
    expect(fromTax).not.toContain(subtotal.id);
    expect(affectedConsumers(g, { paths: ['Notes/Unrelated.md'] })).toEqual([]);
    expect(grand.explanation).toBe('Current.');
    const sub = g.subscriptions.find((s) => s.consumer === grand.id)!;
    expect(sub.identity).toBe(dependencyIdentity(sub.dependencies, false));
    expect(sub.clock).toBe(false);
    d.blocks[0]!.expression = 'if(true,5,prop("Gone"))';
    const stale = inspectDocumentDependencies(d, databases);
    expect(stale.nodes.find((n) => n.label === 'Subtotal')!.value).toBe(5);
    expect(stale.nodes.find((n) => n.label === 'Grand')!.explanation).toMatch(/^Stale:/);
    const clocked = newDocument('Clock');
    clocked.properties = { Tax: 1 };
    clocked.blocks = [
      { id: 'clock', type: 'formula', property: 'Clock', expression: 'now()' },
      { id: 'taxed', type: 'formula', property: 'Taxed', expression: 'prop("Tax")' },
    ];
    const report = inspectDocumentDependencies(clocked, {});
    const clock = report.subscriptions.find((s) => s.consumer.endsWith(':clock'))!;
    const taxed = report.subscriptions.find((s) => s.consumer.endsWith(':taxed'))!;
    expect(clock.clock).toBe(true);
    expect(affectedConsumers(report, { clock: true })).toEqual([clock.consumer]);
    expect(affectedConsumers(report, { ids: [report.nodes.find((n) => n.label === 'Tax')!.id] })).toEqual([
      taxed.consumer,
    ]);
    expect(report.nodes.find((n) => n.id === clock.consumer)!.explanation).toMatch(/does not write/);
  });
  it('refreshes the page clock at UTC minute boundaries and never changes source', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T23:59:48Z'));
    const d = newDocument();
    d.blocks = [{ id: 'clock', type: 'formula', property: 'Clock', expression: 'now()' }];
    const source = serializeDocument(d);
    expect(formulaClockNow().toISOString()).toBe('2026-01-01T23:59:00.000Z');
    expect(evaluateDocument(d)[0]!.value).toBe('2026-01-01T23:59:00.000Z');
    vi.setSystemTime(new Date('2026-01-02T00:00:01Z'));
    expect(evaluateDocument(d)[0]!.value).toBe('2026-01-02T00:00:00.000Z');
    expect(serializeDocument(d)).toBe(source);
  });
});

describe('inline native atom contracts', () => {
  const rich = (nodes: unknown[]) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: nodes }],
  });
  it('keeps atom IDs and expressions across JSON and Markdown export without executing actions', async () => {
    const { parseDocument, documentMarkdown } = await import('./connected-document');
    const d = newDocument();
    d.properties = { Price: 5 };
    d.blocks = [
      {
        id: 'text',
        type: 'paragraph',
        rich: rich([
          { type: 'text', text: 'Cost ' },
          { type: 'inlineFormula', attrs: { id: 'formula', expression: 'prop("Price")*2' } },
          { type: 'inlineButton', attrs: { id: 'button', action: 'add', label: 'Add' } },
        ]) as never,
      },
    ];
    const next = parseDocument(serializeDocument(d));
    expect(next.blocks[0]!.rich).toEqual(d.blocks[0]!.rich);
    expect(documentMarkdown(next)).toContain('{{= prop("Price")*2 }}');
    expect(documentMarkdown(next)).toContain('[Action: Add]');
    expect(next.properties['Price']).toBe(5);
  });
  for (const nodes of [
    [{ type: 'inlineFormula', attrs: { expression: '1' } }],
    [
      { type: 'inlineFormula', attrs: { id: 'one', expression: '1' } },
      { type: 'inlineFormula', attrs: { id: 'one', expression: '2' } },
    ],
    [{ type: 'inlineButton', attrs: { id: 'one', action: '__proto__' } }],
    [{ type: 'inlineFormula', attrs: { id: 'one', expression: 23 } }],
  ])
    it('rejects malformed or duplicate atoms ' + JSON.stringify(nodes), async () => {
      const { parseDocument } = await import('./connected-document');
      const d = newDocument();
      d.blocks = [{ id: 'text', type: 'paragraph', rich: rich(nodes) as never }];
      expect(() => parseDocument(serializeDocument(d))).toThrow();
    });
  it('includes inline expressions in dependency reports', () => {
    const { d, databases } = setup();
    d.blocks.push({
      id: 'text',
      type: 'paragraph',
      rich: rich([
        { type: 'inlineFormula', attrs: { id: 'atom', expression: 'prop("Grand")' } },
      ]) as never,
    });
    const g = inspectDocumentDependencies(d, databases),
      node = g.nodes.find((n) => n.id === 'inline:text:atom')!;
    expect(node.value).toBe(22);
    expect(node.dependencies).toContain('formula:' + d.id + ':grand');
  });
});
