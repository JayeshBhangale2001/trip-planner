import { describe, it, expect } from 'vitest';
import { wikiTablePipes } from './wiki-tables';
import { parseWikiLinks } from './wikilinks';
import { renderMarkdown } from './markdown';
const table = '| Place | Km |\n|---|---:|\n| [[Places/Leh.md#Visit|Leh]] | 256 |';
describe('wiki aliases in tables', () => {
  it('escapes aliases once and reads both forms', () => {
    const escaped = wikiTablePipes(table, true);
    expect(escaped).toContain('#Visit\\|Leh');
    expect(wikiTablePipes(escaped, true)).toBe(escaped);
    expect(wikiTablePipes(escaped, false)).toBe(table);
    for (const s of [table, escaped]) {
      expect(parseWikiLinks(s)[0]).toMatchObject({
        target: 'Places/Leh.md',
        heading: 'Visit',
        display: 'Leh',
      });
      const html = renderMarkdown(s, { files: ['Places/Leh.md'] });
      expect(html).toContain('data-path="Places/Leh.md"');
      expect(html).toContain('>Leh</a>');
    }
  });
  it('preserves code and non-table links', () => {
    const s = '[[A|B]]\n\n```md\n' + table + '\n```\n\n| Name |\n|---|\n| `[[A|B]]` |';
    expect(wikiTablePipes(s, true)).toBe(s);
  });
  it('does not turn ordinary table separators or URL cells into escapes', () => {
    const s = '| Name | Link |\n|---|---|\n| [[A|Alias]] | [Web](https://example.test/a) |';
    expect(wikiTablePipes(s, true)).toContain('[[A\\|Alias]] | [Web](https://example.test/a) |');
  });
});
