import { describe, expect, it } from 'vitest';
import { previewText } from './palette-preview';

describe('previewText', () => {
  it('drops front matter and keeps the first lines', () => {
    expect(previewText('---\nicon: 🥗\n---\n# Welcome\n\nA note.')).toBe('Welcome\nA note.');
  });

  it('returns nothing for an empty note', () => {
    expect(previewText('---\ntitle: x\n---\n')).toBe('');
  });

  it('shows human names, never raw JSON, for a database page', () => {
    const raw = JSON.stringify({
      version: 1,
      kind: 'database',
      title: 'Places',
      properties: [{ name: 'Name' }],
      rows: [{ id: 'r1', values: { p1: 'Leh' } }]
    });
    const preview = previewText(raw);
    expect(preview).toContain('Places');
    expect(preview).toContain('Leh');
    expect(preview).not.toContain('"kind"');
    expect(preview).not.toContain('{');
    expect(preview).not.toContain('r1');
  });

  it('shows the page title, never raw JSON, for a mindpage', () => {
    const raw = JSON.stringify({ version: 1, kind: 'mindpage', title: 'Explore India', blocks: [] });
    const preview = previewText(raw);
    expect(preview).toContain('Explore India');
    expect(preview).not.toContain('"kind"');
    expect(preview).not.toContain('{');
  });

  it('returns nothing for unparseable JSON instead of leaking it', () => {
    expect(previewText('{not json')).toBe('');
  });
});
