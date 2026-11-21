import { describe, it, expect } from 'vitest';
import { promoteMarkdown } from './markdown-promotion';
import { portableDocument } from './portable-document';
import { newDocument, documentContext } from './connected-document';
describe('portable rich document exports', () => {
  it('preserves rich marks, tables, ordered lists, Unicode and literal fences', () => {
    const d = promoteMarkdown(
        '# भारत\n\n**Bold** *italic* ~~strike~~ `&amp;`\n\n3. Three\n4. Four\n\n| Name | Value |\n| --- | --- |\n| A | B |\n\n```js\nconst s="```";\n```',
        'Original.md',
        'copy',
      ).document,
      b = portableDocument(d, documentContext(d));
    expect(b.markdown).toContain('**Bold**');
    expect(b.markdown).toContain('3. Three');
    expect(b.markdown).toContain('| Name | Value |');
    expect(b.markdown).toContain('````js');
    expect(b.html).toContain('<strong>Bold</strong>');
    expect(b.html).toContain('<table>');
    expect(b.html).toContain('<ol start="3">');
    expect(b.nativeJson).toContain('भारत');
  });
  it('never executes raw HTML or active URL protocols in either export', () => {
    const d = newDocument('Safe');
    d.blocks = [
      { id: 'html', type: 'html', source: '<script>alert(1)</script>' },
      { id: 'bad', type: 'link', text: 'Bad', url: ' javascript:alert(1)' },
      {
        id: 'paragraph',
        type: 'paragraph',
        rich: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Unsafe',
                  marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                },
              ],
            },
          ],
        },
      },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.html).not.toContain('<script>');
    expect(b.html).not.toContain('href="javascript:');
    expect(b.html).not.toContain('href=" javascript:');
    expect(b.manifest.notices.some((n) => n.message.includes('Unsafe URL'))).toBe(true);
    expect(JSON.parse(b.nativeJson).blocks[0].source).toContain('<script>');
  });
  it('retains interactive definitions in native JSON and labels their portable placeholders', () => {
    const d = newDocument('Interactive');
    d.blocks = [
      { id: 'b', type: 'button', text: 'Go' },
      { id: 'db', type: 'database', binding: 'places' },
      { id: 'image', type: 'image', url: 'Assets/photo.jpg', text: 'Photo' },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.markdown).toContain('[button: Go]');
    expect(b.manifest.assets).toEqual(['Assets/photo.jpg']);
    expect(b.manifest.notices.some((n) => n.type === 'assets')).toBe(true);
    expect(JSON.parse(b.nativeJson).blocks).toEqual(d.blocks);
  });
  it('exports inline expressions as inert code markers, and keeps native IDs', () => {
    const d = newDocument();
    d.blocks = [
      {
        id: 'p',
        type: 'paragraph',
        rich: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'inlineFormula',
                  attrs: { id: 'atom', expression: '"<script>alert(1)</script>"' },
                },
                { type: 'inlineButton', attrs: { id: 'button', action: 'go', label: 'Go' } },
              ],
            },
          ],
        },
      },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.markdown).toContain('` {{=');
    expect(b.html).toContain('&lt;script&gt;');
    expect(b.html).not.toContain('<script>');
    expect(b.markdown).toContain('[Action: Go]');
    expect(b.nativeJson).toContain('"id": "atom"');
  });
});

describe('literal Markdown punctuation', () => {
  it('does not turn escaped paragraph text into headings, lists or math on export', () => {
    const source = '\\# Literal heading\n\n3\\. Plain numbering\n\n\\$literal\\$';
    const d = promoteMarkdown(source, 'Original.md', 'literal').document,
      b = portableDocument(d, documentContext(d)),
      again = promoteMarkdown(b.markdown, 'Export.md', 'copy');
    expect(b.markdown).toContain('\\# Literal heading');
    expect(b.markdown).toContain('3\\. Plain numbering');
    expect(again.document.blocks.filter((b) => b.type === 'heading')).toHaveLength(1);
  });
});
