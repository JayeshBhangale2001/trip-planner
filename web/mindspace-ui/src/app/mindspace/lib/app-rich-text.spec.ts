import { describe, it, expect } from 'vitest';
import { richVisualHint, richHasContent, safeRichLink } from './app-rich-text';
import { expenseStarter, prepareAppRecord, recordValues } from './app-records';
import { parseDatabase } from './database';
describe('native Markdown fields', () => {
  it.each([
    'hello',
    '# Heading\n\n**strong** and *em*',
    '- [ ] Walk\n- [x] Read',
    '```html\n<script>literal</script>\n```',
  ])('accepts the visual subset: %s', (value) => expect(richVisualHint(value)).toBeNull());
  it.each([
    '<b>raw</b>',
    '#### Deep heading',
    '> > > > > > > > > Deep nesting',
    '[[Note]]',
    '![](photo.jpg)',
    '$x$',
    '| A | B |\n|---|---|',
    '[x]: https://example.com',
    '```\nunclosed',
    '    indented',
    '---\ntitle: frontmatter\n---',
  ])('preserves advanced syntax in Source: %s', (value) =>
    expect(richVisualHint(value)).toBeTruthy(),
  );
  it.each(['', '  ', '** **', '- [ ] ', '## ', '1. '])('rejects empty formatting: %s', (value) =>
    expect(richHasContent(value)).toBe(false),
  );
  it.each(['123', '**0**', '- [ ] Train', '[Visit](https://example.com)', '```js\n0\n```'])(
    'recognizes content: %s',
    (value) => expect(richHasContent(value)).toBe(true),
  );
  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///a',
    '//evil.test',
    'java\nscript:alert(1)',
    '\\evil',
  ])('rejects unsafe destinations: %s', (value) => expect(safeRichLink(value)).toBe(false));
  it.each([
    'https://example.com',
    'mailto:me@example.com',
    '../Notes/Test.md',
    'My%20Note.md',
    'My Folder.md',
    '#Heading',
  ])('allows explicit supported destinations: %s', (value) =>
    expect(safeRichLink(value)).toBe(true),
  );
  it('validates metadata without changing legacy text databases', () => {
    const db = JSON.parse(expenseStarter().files[0].text);
    expect(
      parseDatabase(JSON.stringify(db)).properties.find((p) => p.id === 'notes')?.contentFormat,
    ).toBeUndefined();
    db.properties.find((p: any) => p.id === 'notes').contentFormat = 'markdown';
    expect(
      parseDatabase(JSON.stringify(db)).properties.find((p) => p.id === 'notes')?.contentFormat,
    ).toBe('markdown');
    db.properties[0].contentFormat = 'markdown';
    expect(() => parseDatabase(JSON.stringify(db))).toThrow('Invalid property');
  });
  it('uses identical required and size validation for native commands, preserving exact strings', () => {
    const s = expenseStarter(),
      db = JSON.parse(s.files[0].text),
      path = s.files[0].path;
    db.properties.find((p: any) => p.id === 'notes').contentFormat = 'markdown';
    const fields = [{ property: 'notes', required: true }];
    expect(() => recordValues(db.properties, fields, { notes: '** **' })).toThrow('required');
    expect(() => recordValues(db.properties, fields, { notes: 'x'.repeat(10001) })).toThrow(
      '10,000',
    );
    expect(recordValues(db.properties, fields, { notes: 'x'.repeat(10000) }).notes).toHaveLength(
      10000,
    );
    s.app.actions.save = {
      kind: 'save-record',
      query: 'transactions',
      fields: [{ property: 'name' }, { property: 'currency' }, ...fields],
    };
    const value = '<section>[[Preserve this]]</section>\n\n| A | B |\n|---|---|\n';
    const op = prepareAppRecord(
      JSON.stringify(s.app),
      { [path]: JSON.stringify(db) },
      3,
      {
        action: 'save',
        id: 'rich',
        mode: 'create',
        values: { name: 'Rich', currency: 'INR', notes: value },
        state: {},
      },
      '2026-11-28T10:00:00Z',
    );
    expect(JSON.parse(op.text).rows[0].values.notes).toBe(value);
    expect(op.expectedRevision).toBe(3);
  });
});
