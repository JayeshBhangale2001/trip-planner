import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractHeadings, extractTags, renderMarkdown, toggleTask } from './markdown';

const files = ['Days/Day 1.md', 'Days/Day 2.md', 'Places/Amritsar.md', 'Attachments/amritsar.jpg', 'Flights.md'];

describe('renderMarkdown', () => {
  it('renders wikilinks, aliases, and unresolved notes', () => {
    const html = renderMarkdown('Go [[Day 2|next]] then [[Missing place]].', { files });
    expect(html).toContain('class="internal-link"');
    expect(html).toContain('data-path="Days/Day 2.md"');
    expect(html).toContain('>next<');
    expect(html).toContain('is-unresolved');
    expect(html).toContain('data-href="Missing place"');
  });

  it('renders callouts, tables, tasks, and external links', () => {
    const html = renderMarkdown(
      ['> [!warning]- Pack light', '> Bring a layer.', '', '| Day | Plan |', '| --- | --- |', '| 1 | Temple |', '', '- [ ] Ask the operator', '- [x] Booked', '', '[Map](https://example.com/map)'].join('\n'),
      { files }
    );
    expect(html).toContain('data-callout="warning"');
    expect(html).toContain('is-collapsed');
    expect(html).toContain('Pack light');
    expect(html).toContain('<table>');
    expect(html).toContain('data-task="0"');
    expect(html).toContain('data-task="1" checked');
    expect(html).toContain('class="external-link"');
    expect(html).toContain('href="https://example.com/map"');
    expect(html).not.toContain('<script');
  });

  it('resolves image embeds from anywhere and placeholders when missing', () => {
    const html = renderMarkdown('![[amritsar.jpg|300]]\n\n![[no-photo.jpg]]', {
      files,
      lookup: (path) => (path === 'Attachments/amritsar.jpg' ? { url: 'blob:amritsar' } : null)
    });
    expect(html).toContain('src="blob:amritsar"');
    expect(html).toContain('width:300px');
    expect(html).toContain('is-missing');
    expect(html).toContain('no-photo.jpg');
  });

  it('embeds a note and does not recurse forever', () => {
    const html = renderMarkdown('![[Day 2#Route]]', {
      files,
      lookup: (path) =>
        path === 'Days/Day 2.md'
          ? { text: '# Day 2\n\n## Route\n\nDrive north.\n\n![[Day 2]]\n\n## Stay\n\nHotel.' }
          : null
    });
    expect(html).toContain('Drive north.');
    expect(html).not.toContain('Hotel.');
    expect(html).toContain('Already shown');
  });

  it('hides frontmatter and skips links inside code', () => {
    const html = renderMarkdown('---\ntags: [himachal]\n---\n\n# Day\n\n```\n[[Day 2]]\n```\n\n[[Day 2]]', { files });
    expect(html).not.toContain('himachal');
    expect(html).toContain('[[Day 2]]');
    expect(html).toContain('<code');
    expect(html.match(/data-path="Days\/Day 2.md"/g)?.length).toBe(1);
  });

  it('renders a sample day note with callouts and wikilinks', () => {
    const text = readFileSync(new URL('../../../../../../samples/demo-vault/Days/Day 1.md', import.meta.url), 'utf8');
    const html = renderMarkdown(text, { files: ['Days/Day 1.md', 'Days/Day 2.md', '00 Trip Overview.md', 'Places/Amritsar.md', 'Places/Golden Temple.md', 'Attachments/amritsar.jpg'] });
    expect(html).toContain('data-callout="summary"');
    expect(html).toContain('data-callout="tip"');
    expect(html).toContain('data-path="Days/Day 2.md"');
    expect(html).toContain('is-missing');
    expect(html).toContain('hero-day-1-golden-temple.jpg');
  });
});

describe('tasks, headings, and tags', () => {
  it('toggles the nth checkbox and ignores code fences', () => {
    const source = '- [ ] one\n\n```\n- [ ] hidden\n```\n\n> [!todo] List\n> - [x] two';
    const toggled = toggleTask(source, 0);
    expect(toggled.startsWith('- [x] one')).toBe(true);
    expect(toggleTask(toggled, 1)).toContain('> - [ ] two');
    expect(toggleTask(source, 5)).toBe(source);
  });

  it('renders highlights, math, footnotes, and hides comments', () => {
    const html = renderMarkdown('==marked== and $E = mc^2$.\n\n%% secret %%\n\nA note.[^1]\n\n[^1]: The source.\n');
    expect(html).toContain('<mark>marked</mark>');
    expect(html).toContain('katex');
    expect(html).not.toContain('secret');
    expect(html).toContain('The source.');
    expect(html).toContain('class="footnotes"');
  });

  it('lists headings and both kinds of tags', () => {
    const source = '---\ntags: [himachal, day]\n---\n\n# Day 1 · Pune\n\n## Route\n\nA #place/amritsar note.\n\n```\n#not-a-tag\n```\n';
    expect(extractHeadings(source).map((heading) => heading.text)).toEqual(['Day 1 · Pune', 'Route']);
    expect(extractTags(source)).toEqual(['day', 'himachal', 'place/amritsar']);
  });
});
