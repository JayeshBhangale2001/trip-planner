// @vitest-environment jsdom
import { it, expect } from 'vitest';
import { renderMarkdown } from './markdown';
const ctx = {
  files: ['Notes/Start.md', 'Notes/My Page.md', 'Assets/a.jpg'],
  sourcePath: 'Notes/Start.md',
  vaultName: 'My Vault',
  origin: 'https://mindspace.example',
};
it('renders Markdown and reference-style note links as internal navigation', () => {
  const html = renderMarkdown(
    '[**Next**](My%20Page.md#My%20Heading)\n\n[Reference][ref]\n\n[ref]: ../Assets/a.jpg',
    ctx,
  );
  expect(html).toContain('data-path="Notes/My Page.md"');
  expect(html).toContain('data-heading="My Heading"');
  expect(html).toContain('<strong>Next</strong>');
  expect(html).toContain('data-path="Assets/a.jpg"');
  expect(html).not.toContain('target="_blank"');
});
it('recognizes same-vault app URLs but retains external links and heading anchors', () => {
  const html = renderMarkdown(
    '[App](/v/My%20Vault/Notes/My%20Page.md) [Web](https://example.com/page) [Heading](#Overview)',
    ctx,
  );
  expect(html).toContain('data-path="Notes/My Page.md"');
  expect(html).toContain('href="https://example.com/page"');
  expect(html).toContain('target="_blank"');
  expect(html).toContain('href="#Overview"');
});
it('marks missing relative notes without allowing a browser reload or traversal', () => {
  const html = renderMarkdown('[Missing](./Missing.md) [Invalid](../../Outside.md)', ctx);
  expect(html).toContain('data-href="Notes/Missing.md"');
  expect(html).toContain('data-link-error="Invalid vault link"');
  expect(html).not.toContain(' href="../../Outside.md"');
});

it('unsupported relative file links never open a new connection-page tab', () => {
  const html = renderMarkdown('[Unavailable](missing.zip)', ctx);
  expect(html).toContain('data-link-error="Invalid or unavailable link"');
  expect(html).not.toContain('target="_blank"');
});
