import { describe, expect, it } from 'vitest';
import { displaySearchName, fuzzyMatch, humanSnippetLine, searchDocuments } from './search';

describe('displaySearchName', () => {
  it('strips storage extensions so results show human names (G-08)', () => {
    expect(displaySearchName('Places.database.json')).toBe('Places');
    expect(displaySearchName('Explore India.mindpage.json')).toBe('Explore India');
    expect(displaySearchName('Places.database')).toBe('Places');
    expect(displaySearchName('Explore India.mindpage')).toBe('Explore India');
    expect(displaySearchName('folder/Welcome.md')).toBe('Welcome');
    expect(displaySearchName('Board.canvas')).toBe('Board');
  });
});

describe('humanSnippetLine', () => {
  it('removes markdown markers and link targets', () => {
    expect(humanSnippetLine('# **Welcome** to [Markdown](Markdown.md)')).toBe('Welcome to Markdown');
    expect(humanSnippetLine('- [ ] a task')).toBe('[ ] a task');
  });

  it('drops JSON-looking lines', () => {
    expect(humanSnippetLine('{"kind": "database"}')).toBe('');
    expect(humanSnippetLine('"title": "Places"')).toBe('');
    expect(humanSnippetLine('')).toBe('');
  });
});

describe('searchDocuments', () => {
  it('matches markdown text with a readable snippet', () => {
    const hits = searchDocuments([{ path: 'Welcome.md', text: '# Welcome\n\nPlan the Leh trip.' }], 'leh');
    expect(hits).toHaveLength(1);
    expect(hits[0].snippet).toContain('Leh trip');
    expect(hits[0].snippet).not.toContain('#');
  });

  it('never leaks raw JSON for JSON-backed pages', () => {
    const raw = JSON.stringify({ version: 1, kind: 'database', title: 'Places', rows: [{ id: 'r1' }] });
    const hits = searchDocuments([{ path: 'Places.database.json', text: raw }], 'places');
    expect(hits).toHaveLength(1);
    expect(hits[0].snippet).toBe('Places');
    expect(hits[0].snippet).not.toContain('"kind"');
    expect(hits[0].snippet).not.toContain('{');
  });

  it('does not match JSON body words that are not the name', () => {
    const raw = JSON.stringify({ version: 1, kind: 'database', title: 'Placessecret', rows: [] });
    const hits = searchDocuments([{ path: 'Other.database.json', text: raw }], 'kind');
    expect(hits).toHaveLength(0);
  });

  it('fuzzyMatch labels carry no extension', () => {
    const hits = fuzzyMatch('places', ['Places.database.json', 'Welcome.md']);
    expect(hits[0].label).toBe('Places');
  });
});
