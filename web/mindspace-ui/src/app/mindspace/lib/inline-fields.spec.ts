// @vitest-environment jsdom
import { it, expect } from 'vitest';
import { inlineCalculator, inlineFields } from './inline-fields';
import { renderMarkdown } from './markdown';
it('combines YAML and named inline fields with dependent calculations', () => {
  const source =
    '---\nPrice: 20\n---\nQuantity:: 3\nTotal:: = prop("Price") * prop("Quantity")\nTaxed:: = prop("Total") * 1.1\n\nTotal {{= round(prop("Taxed"), 2) }}';
  expect(inlineCalculator(source).property('Taxed')).toBe(66);
  expect(renderMarkdown(source)).toContain('>66</span>');
});
it('supports typed lists, booleans, Unicode names and prototype-safe fields', () => {
  const c = inlineCalculator('Tags:: ["trip", "work"]\nDone:: true\n预算:: 42\n__proto__:: 8');
  expect(c.evaluate('length(prop("Tags"))')).toBe(2);
  expect(c.property('Done')).toBe(true);
  expect(c.property('预算')).toBe(42);
  expect(c.property('__proto__')).toBe(8);
});
it('excludes fenced code and comments from field collection', () => {
  const data = inlineFields(
    '```md\nFake:: 1\n```\n%%\nPrivate:: 2\n%%\n<!--\nHidden:: 3\n-->\nReal:: 4',
  );
  expect(Object.keys(data.values)).toEqual(['Real']);
});
it('shows a readable calculation error without changing Markdown', () => {
  expect(renderMarkdown('x {{= prop("Missing") }}')).toContain('Unknown field');
  expect(() => inlineCalculator('A:: = prop("B")\nB:: = prop("A")').property('A')).toThrow(
    'Circular',
  );
});
it('does not evaluate inline or fenced code', () => {
  const html = renderMarkdown('`{{= 1+1 }}`\n\n```txt\n{{= 2+2 }}\n```');
  expect(html).toContain('{{= 1+1 }}');
  expect(html).toContain('{{= 2+2 }}');
});
it('escapes calculated HTML and reports syntax errors', () => {
  const html = renderMarkdown('{{= "<img src=x onerror=alert(1)>" }}');
  expect(html).not.toContain('<img');
  expect(renderMarkdown('{{= window.alert(1) }}')).toContain('Unexpected');
});

it('reads Markdown-escaped field expressions emitted by the visual editor', () => {
  expect(
    inlineCalculator('Price:: 20\nQty:: 2\nTotal:: = prop("Price") \\* prop("Qty")').property(
      'Total',
    ),
  ).toBe(40);
});

it('keeps calculated comment markers literal and ignores calculations inside comments', () => {
  expect(renderMarkdown('{{= "%%keep%%" }}')).toContain('%%keep%%');
  expect(renderMarkdown('%% {{= 1/0 }} %%')).not.toContain('Division');
});
