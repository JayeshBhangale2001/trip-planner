import { describe, expect, it } from 'vitest';
import { compileGraphQuery } from './graph-query';
import { buildGraph, matchesQuery, nodeColor } from './graph';

const doc = { label: 'Trip', path: 'Notes/My Folder/Trip.md', tags: ['travel/himachal', 'work'], content: 'Exact words here.\nVisit Shimla in winter.' };
const matches = (query: string) => compileGraphQuery(query).matches(doc);
describe('graph query grammar', () => {
  it.each([
    ['', true], ['trip winter', true], ['trip missing', false], ['missing OR winter', true],
    ['missing or winter', true], ['missing Or winter', true],
    ['trip OR missing absent', true], ['missing OR winter absent', false],
    ['(trip OR missing) winter', true], ['(trip OR missing) absent', false],
    ['((trip))', true], ['-(missing OR absent) trip', true], ['-(trip OR absent)', false],
    ['-draft', true], ['-winter', false], ['--winter', true],
    ['"exact words"', true], ['"exact here"', false], ['"OR"', true],
    ['path:"My Folder"', true], ['path:Notes/', true], ['path:Projects/', false],
    ['file:Trip.md', true], ['file:Notes', false], ['file:"Trip.md"', true],
    ['tag:#travel', true], ['tag:travel', true], ['tag:travel/himachal', true],
    ['tag:trav', false], ['tag:travel/other', false], ['tag:TRAVEL', true],
    ['content:Shimla', true], ['line:"Visit Shimla"', true], ['content:Trip', false],
    ['tag:#trip OR tag:#work path:Notes -draft', true],
    ['(tag:#trip OR tag:#work) path:Projects -draft', false],
    ['-path:"My Folder"', false], ['WINTER', true], ['My', false]
  ])('%s → %s', (query, expected) => {
    expect(compileGraphQuery(query).error).toBeNull();
    expect(matches(query)).toBe(expected);
  });
  it.each(['(', ')', '()', 'trip OR', 'OR trip', 'trip OR OR winter', '-', '"unclosed', 'tag:', 'tag:#', 'path:""', 'unknown:thing', '(trip', 'trip)'])('rejects %s without throwing', query => {
    const compiled = compileGraphQuery(query);
    expect(compiled.error).toBeTruthy();
    expect(compiled.matches(doc)).toBe(false);
  });
  it('bounds nesting and handles escaped quotes', () => {
    expect(compileGraphQuery('('.repeat(1000)).error).toBeTruthy();
    expect(compileGraphQuery('"say \\"hello\\""').matches({ ...doc, content: 'say "hello"' })).toBe(true);
  });
  it('feeds body text into filter and group matching, excluding frontmatter', () => {
    const model = buildGraph(new Map([['Trip.md', '---\nsecret: metadata\ntags: [travel/himachal]\n---\nVisit Shimla'] ]));
    const node = model.nodes.find(n => n.path === 'Trip.md')!;
    expect(matchesQuery(node, 'Shimla tag:travel')).toBe(true);
    expect(matchesQuery(node, 'content:metadata')).toBe(false);
    const theme = { node: '#000000', tag: '#111111', attachment: '#222222', unresolved: '#333333' };
    expect(nodeColor(node, [{ query: '(', color: '#abcdef' }, { query: 'content:Shimla', color: '#ff0000' }], theme)).toBe('#ff0000');
  });
});

it('shares body queries with local and global projections and preserves graph settings', async () => {
  const { projectGraph } = await import('./graph');
  const { defaultGraphSettings, parseGraphSettings } = await import('./graph-settings');
  const texts = new Map([
    ['Notes/Trip.md', '#travel/himachal\nWinter journey [[Work]]'],
    ['Notes/Work.md', '#work\nWinter planning [[Trip]]'],
    ['Notes/Draft.md', '#work\nWinter draft [[Trip]]']
  ]);
  const model = buildGraph(texts);
  const settings = { ...defaultGraphSettings(), query: '(tag:travel OR tag:work) path:Notes content:winter -draft', groups: [{ id: 'g', query: 'content:winter', color: '#ff0000' }] };
  for (const scope of ['vault', 'local'] as const) {
    const projected = projectGraph(model, settings, scope, 'Notes/Trip.md');
    expect(projected.nodes.map(n => n.path).sort()).toEqual(['Notes/Trip.md', 'Notes/Work.md']);
    expect(projected.links.length).toBeGreaterThan(0);
  }
  expect(parseGraphSettings(JSON.stringify(settings))).toEqual(settings);
});

it('keeps operators and punctuation inside a quoted literal as text', () => {
  expect(compileGraphQuery('"path:Notes"').matches({ ...doc, content: 'path:Notes' })).toBe(true);
  expect(compileGraphQuery('"Meeting: travel"').matches({ ...doc, content: 'Meeting: travel' })).toBe(true);
  expect(compileGraphQuery('"-draft"').matches({ ...doc, content: '-draft' })).toBe(true);
});
