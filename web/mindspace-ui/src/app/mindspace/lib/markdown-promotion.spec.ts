import { describe, it, expect } from 'vitest';
import { promoteMarkdown } from './markdown-promotion';
import { serializeDocument, parseDocument } from './connected-document';
const convert = (source: string) =>
  promoteMarkdown(source, 'Notes/Original.md', 'copy', ['Notes/Other.md', 'Notes/photo.jpg']);
describe('explicit Markdown promotion', () => {
  it('preserves original bytes, typed frontmatter and stable IDs without editing source', () => {
    const source =
      '---\nname: Café\ncount: 3\nactive: true\ntags: [one, two]\n---\n# नमस्ते 🌏\n\n**Bold** and *italic*.';
    const r = convert(source);
    expect(r.document.provenance!.source).toBe(source);
    expect(r.document.properties).toMatchObject({
      name: 'Café',
      count: 3,
      active: true,
      tags: ['one', 'two'],
    });
    expect(r.document.blocks[0]!.type).toBe('heading');
    expect(serializeDocument(convert(source).document)).toBe(serializeDocument(r.document));
    expect(r.report.originalPreserved).toBe(true);
  });
  it('keeps literal code and formatting marks', () => {
    const d = convert('**bold** *em* ~~gone~~ `&amp;`\n\n```js\nconst html="&amp;";\n```').document;
    expect(JSON.stringify(d.blocks[0]!.rich)).toContain('bold');
    expect(JSON.stringify(d.blocks[0]!.rich)).toContain('&amp;');
    expect(JSON.stringify(d.blocks[1]!.rich)).toContain('&amp;');
  });
  it('retains ordered numbering, nested lists and tasks', () => {
    const d = convert('3. Three\n4. Four\n   - Nested\n\n- [x] Done\n- [ ] Later').document;
    const list = d.blocks[0]!.rich!.content![0]!;
    expect(list.attrs!['start']).toBe(3);
    expect(list.content).toHaveLength(2);
    expect(d.blocks.some((b) => b.type === 'task' && b.checked)).toBe(true);
    expect(d.blocks.some((b) => b.type === 'task' && !b.checked)).toBe(true);
  });
  it('resolves table wiki aliases and relative Markdown links', () => {
    const d = convert(
      '| Place | More |\n| --- | --- |\n| [[Other\\|Read]] | [More](Other.md) |',
    ).document;
    const value = JSON.stringify(d.blocks);
    expect(value).toContain('tableHeader');
    expect(value).toContain('tableCell');
    expect(value).toContain('/Notes/Other.md');
  });
  it('preserves attachments and same-page headings', () => {
    const d = convert('![Photo](photo.jpg)\n\n[Go](#heading)').document;
    expect(d.blocks[0]).toMatchObject({ type: 'image', url: 'Notes/photo.jpg' });
    expect(JSON.stringify(d.blocks[1]!.rich)).toContain('/Notes/Original.md#heading');
  });
  it('converts collapsible callouts into native toggles with children', () => {
    const d = convert('> [!NOTE]- Details\n> Content\n>\n> **More**').document;
    expect(d.blocks[0]).toMatchObject({ type: 'toggle', text: 'Details' });
    expect(d.blocks[0]!.children!.length).toBeGreaterThan(0);
  });
  it('promotes a valid Excalidraw scene and keeps a broken one editable', () => {
    const scene = JSON.stringify({ type: 'excalidraw', elements: [] });
    const good = convert('```excalidraw\n' + scene + '\n```');
    expect(good.document.blocks[0]).toMatchObject({
      type: 'diagram',
      diagram: 'excalidraw',
      text: scene,
    });
    const bad = convert('```excalidraw\nnot json\n```');
    expect(bad.document.blocks[0]).toMatchObject({ type: 'diagram', diagram: 'excalidraw' });
    expect(bad.report.warnings.some((w) => w.reason.includes('not a valid scene'))).toBe(true);
    expect(bad.document.provenance!.source).toContain('not json');
  });
  it('keeps unknown HTML, diagrams and mixed embeds recoverable without running them', () => {
    const source = '<script>alert(1)</script>\n\n```mermaid\ngraph A-->B\n```\n\nSee ![[Other]]';
    const r = convert(source);
    expect(r.document.actions).toEqual([]);
    expect(r.document.provenance!.source).toBe(source);
    expect(r.report.warnings.some((w) => w.reason.includes('html'))).toBe(true);
    expect(r.document.blocks.some((b) => b.type === 'diagram' && b.diagram === 'mermaid')).toBe(
      true,
    );
    expect(r.report.warnings.some((w) => w.reason.includes('Mermaid diagram promoted'))).toBe(true);
    expect(r.report.comparisons.some((c) => c.type === 'diagram' && c.diagram === 'mermaid')).toBe(
      true,
    );
    expect(r.report.warnings.some((w) => w.reason.includes('embed'))).toBe(true);
    expect(r.document.blocks.every((b) => b.type !== 'html')).toBe(true);
  });
  it('keeps unsafe links as literal text, never as actions or HTML', () => {
    const r = convert('[Bad](javascript:alert%281%29)');
    expect(JSON.stringify(r.document.blocks)).not.toContain('"href":"javascript:');
    expect(r.report.warnings).not.toHaveLength(0);
  });
  it('includes source provenance in full native JSON recovery', () => {
    const r = convert('Unknown <thing> content');
    expect(parseDocument(serializeDocument(r.document)).provenance!.source).toBe(
      'Unknown <thing> content',
    );
  });
  it('bounds source size and depth and rejects invalid source paths', () => {
    expect(() => convert('a'.repeat(200001))).toThrow(/200,000/);
    expect(() => promoteMarkdown('hello', '../escape.md', 'id')).toThrow();
    expect(() => convert('> '.repeat(30) + 'deep')).toThrow(/nesting/);
  });
});
describe('promotion recovery limits', () => {
  it('keeps unsupported metadata in source while omitting unsafe property keys', () => {
    const r = convert('---\nconstructor: keep in source\n---\nText');
    expect(Object.hasOwn(r.document.properties, 'constructor')).toBe(false);
    expect(r.document.provenance!.source).toContain('constructor:');
    expect(r.report.warnings.some((w) => w.reason.includes('frontmatter'))).toBe(true);
  });
  it('allows bounded table widths but rejects unbounded rich attributes', () => {
    const d = convert('| A | B |\n| --- | --- |\n| 1 | 2 |').document,
      cell = d.blocks[0]!.rich!.content![0]!.content![0]!.content![0]!;
    cell.attrs!['colwidth'] = [180];
    expect(() => parseDocument(serializeDocument(d))).not.toThrow();
    cell.attrs!['colwidth'] = [20000];
    expect(() => parseDocument(serializeDocument(d))).toThrow();
  });
});
describe('Obsidian conversion fidelity', () => {
  it('keeps real task labels without treating checkbox tokens as unsupported source', () => {
    const r = convert('- [x] Booked\n- [ ] Pack');
    expect(r.document.blocks.map((b) => JSON.stringify(b.rich))).toEqual([
      expect.stringContaining('Booked'),
      expect.stringContaining('Pack'),
    ]);
    expect(r.report.warnings.some((w) => w.reason.includes('checkbox'))).toBe(false);
    expect(r.document.blocks[0]!.children).toHaveLength(0);
  });
  it('preserves standalone wiki images and reports dimensions separately', () => {
    const r = convert('![[photo.jpg|320]]');
    expect(r.document.blocks[0]).toMatchObject({ type: 'image', url: 'Notes/photo.jpg' });
    expect(r.report.warnings.some((w) => w.reason.includes('dimensions'))).toBe(true);
  });
  it('preserves both initially collapsed and expanded callout toggles', () => {
    const closed = convert('> [!NOTE]- Details\n> Body').document.blocks[0]!,
      open = convert('> [!TIP]+ Tips\n> Body').document.blocks[0]!;
    expect(closed).toMatchObject({ type: 'toggle', collapsed: true });
    expect(open).toMatchObject({ type: 'toggle', collapsed: false });
  });
  it('retains block-link fragments in links to source notes', () => {
    const r = convert('[[Other#^block-id|Read]]');
    expect(JSON.stringify(r.document.blocks)).toContain('/Notes/Other.md#^block-id');
  });
});
