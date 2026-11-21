import { describe, it, expect } from 'vitest';
import {
  buildContentMap,
  validateMapDocument,
  mapForSave,
  mapIsStale,
  sourceMarkdown,
  resolveContentPath,
  type ContentNode,
} from './content-map';
import { contentMindTree, renameNode, canReparent } from './mindmap';
import { sandboxedHtml } from './html-document';
const flatten = (n: ContentNode): ContentNode[] => [n, ...n.children.flatMap(flatten)];
const db = JSON.stringify({
  version: 1,
  name: 'Workout',
  properties: [
    { id: 'name', name: 'Exercise', type: 'title' },
    { id: 'session', name: 'Session', type: 'text' },
    { id: 'sets', name: 'Sets', type: 'number' },
  ],
  rows: [
    {
      id: 'a',
      values: { name: 'Row', session: 'Pull B', sets: 3 },
      page: 'Row.md',
      created: '2026-01-01',
      updated: '2026-01-01',
    },
    {
      id: 'b',
      values: { name: 'Bench', session: 'Push A', sets: 3 },
      created: '2026-01-01',
      updated: '2026-01-01',
    },
  ],
  views: [
    {
      id: 'pull',
      name: 'Pull B',
      type: 'table',
      filters: [{ id: 'f', property: 'session', operator: 'equals', value: 'Pull B' }],
      sorts: [],
      filterMode: 'and',
    },
  ],
  templates: [],
});
describe('content-aware maps', () => {
  it('includes paragraph, table prescription, and linked full instructions', () => {
    const files = {
      'Pull B.md':
        '# Pull B\nRow first\n\n| Exercise | Sets | Rest |\n|---|---:|---:|\n| [[Row]] | 3 | 120 sec |',
      'Row.md': '# Row\n## Instructions\nPull towards your torso.',
    };
    const map = buildContentMap('Pull B.md', files);
    const nodes = flatten(map.root);
    expect(nodes.some((n) => n.kind === 'paragraph')).toBe(true);
    const row = nodes.find((n) => n.kind === 'row')!;
    expect(row.label).toContain('Sets: 3');
    expect(row.body).toContain('Row.md');
    expect(map.sources['Row.md']).toBeDefined();
    expect(map.sources['Pull B.md']).toBeDefined();
  });
  it('keeps wikilink aliases and escaped table pipes inside a cell', () => {
    const map = buildContentMap('A.md', {
      'A.md': '| Name | Value |\n|---|---|\n| [[A|Alias]] | one \\| two |',
    });
    const row = flatten(map.root).find((n) => n.kind === 'row')!;
    expect(row.label).toContain('Alias');
    expect(row.body).toContain('one');
  });
  it('respects a selected native database view and previews calculated cells', () => {
    const files = {
      'Plan.md': '# Plan\n![[Workout.database.json#view:pull]]',
      'Workout.database.json': db,
      'Row.md': '# Row\nUse controlled reps.',
    };
    const map = buildContentMap('Plan.md', files);
    const rows = flatten(map.root).filter((n) => n.kind === 'record');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.label).toContain('Row');
    expect(rows[0]!.body).toContain('Sets');
    expect(rows[0]!.body).toContain('Row.md');
  });
  it('keeps complete section content and ignores fenced pseudo headings', () => {
    const files = {
      'A.md': '# A\n## Warm up\nFull paragraph\n- light set\n## Work\n```\n# Hidden\n```\nGo',
    };
    const map = buildContentMap('A.md', files);
    const section = flatten(map.root).find((n) => n.label === 'Warm up')!;
    expect(section.body).toContain('light set');
    expect(section.body).not.toContain('## Work');
    expect(flatten(map.root).some((n) => n.label === 'Hidden')).toBe(false);
  });
  it('bounds nodes and reports omitted rows', () => {
    const source = '# A\n' + Array.from({ length: 400 }, (_, i) => '- Item ' + i).join('\n');
    const map = buildContentMap('A.md', { 'A.md': source }, {}, { maxNodes: 10 });
    expect(flatten(map.root)).toHaveLength(10);
    expect(map.omitted).toBeGreaterThan(0);
  });
  it('serializes references and rehydrates content without copying source bodies', () => {
    const files = { 'A.md': '# A\n## Heading\nContent' };
    const doc = buildContentMap('A.md', files, { 'A.md': 4 });
    const saved = JSON.parse(mapForSave(doc));
    expect(saved.root.body).toBeUndefined();
    expect(sourceMarkdown(saved.root, files)).toContain('Content');
    expect(mapIsStale(doc, { 'A.md': 'changed' })).toBe(true);
    expect(validateMapDocument(saved, files).sources['A.md']!.revision).toBe(4);
  });
  it('rejects duplicate IDs, unavailable sources and invalid ranges', () => {
    const doc = buildContentMap('A.md', { 'A.md': '# A\n- B' });
    const clone = () => JSON.parse(JSON.stringify(doc));
    let d = clone();
    d.root.children[0].id = 'root';
    expect(() => validateMapDocument(d)).toThrow();
    d = clone();
    d.root.source.line = -1;
    expect(() => validateMapDocument(d)).toThrow();
    expect(() => validateMapDocument(doc, {})).toThrow();
  });
  it('does not pick ambiguous linked filenames', () => {
    expect(resolveContentPath('Row', 'P.md', { 'One/Row.md': '', 'Two/Row.md': '' })).toBeNull();
  });
  it('derived nodes cannot reparent or rewrite Markdown', () => {
    const source = '# A\nParagraph';
    const root = contentMindTree('A.md', { 'A.md': source });
    const child = root.children[0]!;
    expect(child.derived).toBe(true);
    expect(canReparent(root, child.id, root.id)).toBe(false);
    expect(renameNode(source, root, child.id, 'oops').markdown).toBe(source);
  });
});
it('stale database record cards resolve current row IDs rather than dumping database JSON', () => {
  const files = { 'Workout.database.json': db, 'Row.md': '# Row\nInstructions' };
  const saved = JSON.parse(mapForSave(buildContentMap('Workout.database.json', files)));
  const updated = JSON.parse(db);
  updated.rows[0].values.name = 'Updated Row';
  const tree = contentMindTree(
    'Workout.database.json',
    { ...files, 'Workout.database.json': JSON.stringify(updated) },
    saved,
  );
  const find = (n: any): any => (n.source?.rowId === 'a' ? n : n.children.map(find).find(Boolean));
  const record = find(tree);
  expect(record.detail).toContain('Updated Row');
  expect(record.detail).toContain('Sets');
  expect(record.detail).not.toContain('"version":1');
});
describe('interactive HTML isolation', () => {
  it('places a restrictive policy before all imported content', () => {
    const html = sandboxedHtml('<script>document.body.textContent="ready"</script>');
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script>'));
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("form-action 'none'");
    expect(html).not.toContain('allow-same-origin');
  });
});

it('resolves linked instructions from escaped aliases saved by a table editor',()=>{
 const map=buildContentMap('Plan.md',{'Plan.md':'| Exercise | Sets |\n|---|---|\n| [[Row\\|Pull]] | 3 |','Row.md':'# Row\nInstructions'});
 expect(map.sources['Row.md']).toBeDefined();
 const row=flatten(map.root).find(n=>n.kind==='row')!;expect(row.label).toContain('Pull');expect(row.body).toContain('Row.md');
});
