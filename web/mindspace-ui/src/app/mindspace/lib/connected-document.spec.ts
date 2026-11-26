import { describe, it, expect } from 'vitest';
import { newDatabase, newRow, serializeDatabase, parseDatabase } from './database';
import {
  newDocument,
  parseDocument,
  serializeDocument,
  applyDocumentOperations,
  documentContext,
  evaluateDocument,
  runDocumentAction,
  documentMarkdown,
  type DocumentBlock,
} from './connected-document';
import { COMPONENT_CATALOG, COMPONENT_TAGS, parseComponentTemplate, templateValue, componentUrl } from './component-template';
describe('connected documents', () => {
  it('round trips a native page without changing formats', () => {
    const d = newDocument('Trip');
    expect(parseDocument(serializeDocument(d))).toEqual(d);
    expect(() => parseDocument('# Markdown')).toThrow();
  });
  it('rejects unknown versions, unsafe keys and duplicate nested IDs', () => {
    const d = newDocument();
    expect(() => parseDocument(JSON.stringify({ ...d, version: 2 }))).toThrow();
    expect(() =>
      parseDocument(JSON.stringify({ ...d, properties: JSON.parse('{"__proto__":1}') })),
    ).toThrow();
    d.blocks.push({ id: 'columns', type: 'columns', children: [d.blocks[0]!] });
    expect(() => parseDocument(serializeDocument(d))).toThrow(/unique/);
  });
  it('rejects unbound or mixed-target action definitions', () => {
    const d = newDocument();
    d.actions = [
      {
        id: 'a',
        label: 'a',
        target: 'Secret.database.json',
        operations: [{ kind: 'trash-row', row: 'r' }],
      },
    ];
    expect(() => parseDocument(serializeDocument(d))).toThrow();
    d.bindings = { data: 'Secret.database.json' };
    d.actions[0]!.operations.push({ kind: 'set-property', property: 'a', value: 2 });
    expect(() => parseDocument(serializeDocument(d))).toThrow(/one/);
  });
  it('rejects traversal and malformed controls, rich text, components', () => {
    const d = newDocument();
    d.bindings = { data: '../Secret.database.json' };
    expect(() => parseDocument(serializeDocument(d))).toThrow();
    d.bindings = {};
    d.blocks[0]!.rich = { type: 'script' };
    expect(() => parseDocument(serializeDocument(d))).toThrow(/rich/);
  });
  it('calculates dependencies and updates after control changes', () => {
    const d = newDocument();
    d.properties = { Price: 10, Quantity: 2 };
    d.blocks = [
      {
        id: 'total',
        type: 'formula',
        property: 'Total',
        expression: 'prop("Price") * prop("Quantity")',
      },
      { id: 'tax', type: 'formula', property: 'Tax', expression: 'prop("Total") * 0.1' },
    ];
    expect(documentContext(d)('Tax')).toBe(2);
    const next = applyDocumentOperations(d, [
      { kind: 'set-property', property: 'Quantity', value: 4 },
    ]);
    expect(documentContext(next)('Tax')).toBe(4);
    expect(documentContext(d)('Tax')).toBe(2);
  });
  it('returns stable errors for cycles and missing fields', () => {
    const d = newDocument();
    d.blocks = [
      { id: 'a', type: 'formula', property: 'A', expression: 'prop("B")' },
      { id: 'b', type: 'formula', property: 'B', expression: 'prop("A")' },
      { id: 'c', type: 'formula', property: 'C', expression: 'prop("Missing")' },
    ];
    const results = evaluateDocument(d);
    expect(results[0]?.error).toMatch(/Circular/);
    expect(results[2]?.error).toMatch(/Unknown/);
  });
  it('edits batches atomically and leaves the original untouched after failure', () => {
    const d = newDocument();
    expect(() =>
      applyDocumentOperations(d, [
        { kind: 'set-property', property: 'Done', value: true },
        { kind: 'trash-block', id: 'missing' },
      ]),
    ).toThrow();
    expect(d.properties).toEqual({});
  });
  it('restores nested deleted blocks with content', () => {
    const d = newDocument();
    d.blocks = [
      { id: 'c', type: 'columns', children: [{ id: 'p', type: 'paragraph', text: 'Keep me' }] },
    ];
    const deleted = applyDocumentOperations(d, [{ kind: 'trash-block', id: 'p' }]);
    expect(deleted.blocks[0]!.children).toEqual([]);
    expect(deleted.trash?.[0]?.text).toBe('Keep me');
    const restored = applyDocumentOperations(deleted, [{ kind: 'restore-block', id: 'p' }]);
    expect(restored.blocks[1]?.text).toBe('Keep me');
  });
  it('updates stable block IDs and rejects duplicates', () => {
    const d = newDocument(),
      b = d.blocks[0]!;
    const next = applyDocumentOperations(d, [
      { kind: 'update-block', block: { ...b, text: 'Changed' } },
    ]);
    expect(next.blocks[0]?.id).toBe(b.id);
    expect(() => applyDocumentOperations(d, [{ kind: 'append-block', block: b }])).toThrow();
  });
  it('explicit document actions are idempotent and evaluate inputs', () => {
    const d = newDocument();
    d.properties = { Count: 1 };
    d.actions = [
      {
        id: 'increment',
        label: 'Increment',
        operations: [
          {
            kind: 'set-property',
            property: 'Count',
            expression: 'prop("Count") + prop("Input.amount")',
          },
        ],
      },
    ];
    const first = runDocumentAction(
      d,
      'increment',
      serializeDocument(d),
      { amount: 2 },
      'request-1',
      '2026-11-21',
    );
    const latest = parseDocument(first);
    expect(latest.properties['Count']).toBe(3);
    expect(
      runDocumentAction(latest, 'increment', first, { amount: 2 }, 'request-1', '2026-11-21'),
    ).toBe(first);
  });
  it('does not mutate when an action condition disables it', () => {
    const d = newDocument();
    d.actions = [
      {
        id: 'disabled',
        label: 'Disabled',
        disabled: 'true',
        operations: [{ kind: 'set-property', property: 'Value', value: 2 }],
      },
    ];
    expect(() => runDocumentAction(d, 'disabled', serializeDocument(d), {}, 'key', '2026')).toThrow(
      /disabled/,
    );
  });
  it('creates distinct records within an atomic action and replays once', () => {
    const db = newDatabase(),
      d = newDocument();
    d.bindings = { work: 'Work.database.json' };
    const title = db.properties[0]!.id;
    d.actions = [
      {
        id: 'log',
        label: 'Log',
        target: 'Work.database.json',
        operations: [
          { kind: 'create-row', values: { [title]: 'First' } },
          { kind: 'create-row', values: { [title]: 'Second' } },
        ],
      },
    ];
    const first = runDocumentAction(d, 'log', serializeDatabase(db), {}, 'request', '2026-11-21');
    const result = parseDatabase(first);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]!.id).not.toBe(result.rows[1]!.id);
    expect(runDocumentAction(d, 'log', first, {}, 'request', '2026-11-21')).toBe(first);
  });
  it('updates rows using form and row-context expressions', () => {
    const db = newDatabase(),
      d = newDocument(),
      row = newRow(db);
    db.rows.push(row);
    const title = db.properties[0]!.id;
    row.values[title] = 'Before';
    d.bindings = { work: 'Work.database.json' };
    d.actions = [
      {
        id: 'update',
        label: 'Update',
        target: 'Work.database.json',
        operations: [
          {
            kind: 'update-row',
            values: {},
            expressions: { [title]: 'concat(prop("Row.Name"), prop("Input.suffix"))' },
          },
        ],
      },
    ];
    const result = parseDatabase(
      runDocumentAction(
        d,
        'update',
        serializeDatabase(db),
        { rowId: row.id, suffix: ' After' },
        'req',
        '2026',
      ),
    );
    expect(result.rows[0]?.values[title]).toBe('Before After');
  });
  it('retains deleted records for restore and prevents calculated writes', () => {
    const db = newDatabase(),
      d = newDocument(),
      row = newRow(db);
    db.rows.push(row);
    d.bindings = { work: 'Work.database.json' };
    d.actions = [
      {
        id: 'trash',
        label: 'Trash',
        target: 'Work.database.json',
        operations: [{ kind: 'trash-row', row: row.id }],
      },
      {
        id: 'restore',
        label: 'Restore',
        target: 'Work.database.json',
        operations: [{ kind: 'restore-row', row: row.id }],
      },
    ];
    const deleted = runDocumentAction(d, 'trash', serializeDatabase(db), {}, 'a', '2026');
    expect(parseDatabase(deleted).rows).toHaveLength(0);
    expect(
      parseDatabase(runDocumentAction(d, 'restore', deleted, {}, 'b', '2026')).rows[0]?.id,
    ).toBe(row.id);
    db.properties.push({ id: 'computed', name: 'Computed', type: 'formula', formula: '2' });
    d.actions = [
      {
        id: 'bad',
        label: 'Bad',
        target: 'Work.database.json',
        operations: [{ kind: 'update-row', row: row.id, values: { computed: 20 } }],
      },
    ];
    expect(() => runDocumentAction(d, 'bad', serializeDatabase(db), {}, 'c', '2026')).toThrow(
      /calculated/,
    );
  });
  it('exports readable content and labelled interactive placeholders', () => {
    const d = newDocument('Trip');
    d.blocks = [
      { id: 'h', type: 'heading', level: 2, text: 'Day one' },
      { id: 'f', type: 'formula', expression: '2 * 4' },
      { id: 'b', type: 'button', text: 'Shortlist' },
    ];
    const md = documentMarkdown(d);
    expect(md).toContain('## Day one');
    expect(md).toContain('8');
    expect(md).toContain('[button: Shortlist]');
  });
});
describe('built-in component catalog', () => {
  it('covers every supported tag and no custom tags', () => {
    expect(COMPONENT_CATALOG.map((item) => item.tag)).toEqual([...COMPONENT_TAGS]);
    expect(COMPONENT_CATALOG.find((item) => item.tag === 'Button')?.props.find((prop) => prop.name === 'action')?.required).toBe(true);
    expect(COMPONENT_CATALOG.some((item) => item.tag === ('Script' as never))).toBe(false);
  });
});
describe('restricted JSX components', () => {
  it('renders a bounded nested template and formula expressions', () => {
    const ast = parseComponentTemplate(
      '<Card><Heading>Trip</Heading><Value property="Price" /><Text>{prop("Price") * 2}</Text><Button action="save">Save</Button></Card>',
    );
    expect(ast[0]?.children).toHaveLength(4);
    expect(templateValue('prop("Price") * 2', () => 3)).toBe('6');
  });
  for (const source of [
    '<script>alert(1)</script>',
    '<Card onClick="alert(1)"/>',
    '<Card>{(()=>alert(1))()}</Card>',
    '<Card><Text></Card>',
    '<Card src={window.location}/>',
    'import React from "react"; <Unknown/>',
  ])
    it('rejects executable or malformed syntax: ' + source, () => {
      expect(() => {
        const nodes = parseComponentTemplate(source);
        for (const n of nodes) {
          if (n.children?.[0]?.expression) templateValue(n.children[0].expression, () => null);
        }
      }).toThrow();
    });
  it('rejects runaway nesting and unsafe URLs', () => {
    expect(() => parseComponentTemplate('<Card>'.repeat(20) + '</Card>'.repeat(20))).toThrow();
    expect(componentUrl('javascript:alert(1)')).toBe('');
    expect(componentUrl('https://example.com')).toBe('https://example.com');
  });
});
