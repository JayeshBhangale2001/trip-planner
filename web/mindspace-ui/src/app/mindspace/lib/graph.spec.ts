import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  filterGraph,
  graphDistances,
  graphHighlight,
  labelAlpha,
  localGraph,
  matchesGroup,
  matchesQuery,
  nodeColor,
  nodeRadius,
  noteCreated,
  projectGraph,
  revealSchedule,
  type GraphNode
} from './graph';
import { defaultGraphSettings, normalizeGraphSettings, parseGraphSettings } from './graph-settings';
import { GraphSimulation } from './graph-simulation';

const files = ['Welcome.md', 'Links.md', 'Days/Day 1.md', 'Templates/Note.md', 'Attachments/photo.jpg', 'Docs/guide.pdf'];

function texts(entries: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(entries));
}

function ids(nodes: readonly { id: string }[]): string[] {
  return nodes.map((node) => node.id).sort();
}

describe('buildGraph', () => {
  it('indexes wikilinks, unresolved notes, tags, and attachments', () => {
    const model = buildGraph(texts({
      'Welcome.md': '---\ntags: [welcome]\n---\n\nSee [[Links]] and [[Missing]] #idea\n\n![[photo.jpg]]',
      'Links.md': 'Back to [[Welcome]].'
    }), files);
    expect(ids(model.nodes)).toEqual(expect.arrayContaining(['Welcome.md', 'Links.md', 'missing:missing', 'tag:welcome', 'tag:idea', 'Attachments/photo.jpg']));
    expect(model.links).toEqual(expect.arrayContaining([
      { source: 'Welcome.md', target: 'Links.md' },
      { source: 'Links.md', target: 'Welcome.md' },
      { source: 'Welcome.md', target: 'missing:missing' },
      { source: 'Welcome.md', target: 'tag:welcome' },
      { source: 'Welcome.md', target: 'Attachments/photo.jpg' }
    ]));
    const welcome = model.nodes.find((node) => node.id === 'Welcome.md');
    expect(welcome?.degree).toBeGreaterThan(1);
    expect(welcome?.unresolved).toBe(false);
    expect(model.nodes.find((node) => node.id === 'missing:missing')?.kind).toBe('unresolved');
  });

  it('ignores wikilinks inside code and follows canvas file cards', () => {
    const model = buildGraph(texts({
      'A.md': '```\n[[Hidden]]\n```\n[[Shown]]',
      'Board.canvas': JSON.stringify({
        nodes: [
          { id: 't', type: 'text', text: '[[Welcome]]', x: 0, y: 0, width: 10, height: 10 },
          { id: 'f', type: 'file', file: 'Links.md', x: 0, y: 0, width: 10, height: 10 }
        ],
        edges: []
      })
    }), [...files, 'A.md', 'Board.canvas']);
    expect(model.nodes.some((node) => node.id === 'missing:hidden')).toBe(false);
    expect(model.links).toEqual(expect.arrayContaining([
      { source: 'A.md', target: 'missing:shown' },
      { source: 'Board.canvas', target: 'Welcome.md' },
      { source: 'Board.canvas', target: 'Links.md' }
    ]));
  });

  it('builds a thousand-note vault quickly', () => {
    const body = new Map<string, string>();
    for (let i = 0; i < 1000; i++) {
      const previous = i > 0 ? `[[Note ${i - 1}]]` : '';
      const jump = i % 7 === 0 ? ` [[Note ${Math.max(0, i - 13)}]]` : '';
      body.set(`Note ${i}.md`, `# Note ${i}\n\n${previous}${jump} #topic${i % 5}\n`);
    }
    const start = performance.now();
    const model = buildGraph(body, [...body.keys()]);
    expect(performance.now() - start).toBeLessThan(500);
    expect(model.nodes.filter((node) => node.kind === 'note')).toHaveLength(1000);
    expect(model.links.length).toBeGreaterThan(1000);
  });
});

describe('filters and search', () => {
  const model = buildGraph(texts({
    'Welcome.md': '---\ntags: [welcome]\n---\n\n[[Links]]',
    'Links.md': '[[Welcome]]',
    'Days/Day 1.md': '---\ntags: [day]\n---\n\nAlone',
    'Templates/Note.md': 'A template'
  }), files);

  it('hides tags, attachments, unresolved notes, and orphans', () => {
    const tagsOff = filterGraph(model, { ...openFilter(), showTags: false });
    expect(tagsOff.nodes.some((node) => node.kind === 'tag')).toBe(false);
    const filesOnly = filterGraph(model, { ...openFilter(), existingFilesOnly: true });
    expect(filesOnly.nodes.some((node) => node.kind === 'unresolved')).toBe(false);
    const linked = filterGraph(model, { ...openFilter(), showOrphans: false, showTags: false, showAttachments: false });
    expect(ids(linked.nodes)).toEqual(['Links.md', 'Welcome.md']);
  });

  it('matches path, tag, file, AND, OR, negation, and quotes', () => {
    const day = node('Days/Day 1.md');
    const welcome = node('Welcome.md');
    expect(matchesQuery(day, 'path:Days')).toBe(true);
    expect(matchesQuery(welcome, 'path:Days')).toBe(false);
    expect(matchesQuery(day, 'tag:#day')).toBe(true);
    expect(matchesQuery(day, 'tag:day')).toBe(true);
    expect(matchesQuery(welcome, 'tag:day')).toBe(false);
    expect(matchesQuery(day, 'file:"Day 1"')).toBe(true);
    expect(matchesQuery(welcome, 'file:Welcome')).toBe(true);
    expect(matchesQuery(day, 'path:Days tag:day')).toBe(true);
    expect(matchesQuery(day, 'path:Days tag:welcome')).toBe(false);
    expect(matchesQuery(welcome, 'path:Days OR file:Welcome')).toBe(true);
    expect(matchesQuery(day, 'path:Days -tag:welcome')).toBe(true);
    expect(matchesQuery(welcome, '-path:Templates')).toBe(true);
    expect(matchesQuery(node('Templates/Note.md'), '-path:Templates')).toBe(false);
    expect(matchesQuery(day, '')).toBe(true);
  });

  it('colors the first matching group and leaves an empty query uncolored', () => {
    const welcome = node('Welcome.md');
    const theme = { node: '#111', tag: '#222', attachment: '#333', unresolved: '#444' };
    expect(matchesGroup(welcome, '')).toBe(false);
    expect(matchesGroup(welcome, 'file:Welcome')).toBe(true);
    expect(nodeColor(welcome, [{ query: 'file:Missing', color: '#ff0000' }, { query: 'tag:welcome', color: '#00ff00' }], theme)).toBe('#00ff00');
    expect(nodeColor(welcome, [], theme)).toBe('#111');
    expect(nodeColor(node('tag:welcome'), [], theme)).toBe('#222');
  });

  function node(id: string): GraphNode {
    const found = model.nodes.find((item) => item.id === id);
    if (!found) throw new Error(id);
    return found;
  }
});

describe('local graph', () => {
  const model = buildGraph(texts({
    'A.md': '[[B]] [[C]]',
    'B.md': '[[C]]',
    'C.md': '[[E]]',
    'D.md': '[[A]]'
  }), ['A.md', 'B.md', 'C.md', 'D.md', 'E.md']);

  it('walks outgoing and incoming links to the requested depth', () => {
    const near = localGraph(model, 'A.md', { depth: 1, incoming: true, outgoing: true, neighborLinks: true });
    expect(ids(near.nodes)).toEqual(['A.md', 'B.md', 'C.md', 'D.md']);
    const out = localGraph(model, 'A.md', { depth: 1, incoming: false, outgoing: true, neighborLinks: false });
    expect(ids(out.nodes)).toEqual(['A.md', 'B.md', 'C.md']);
    expect(out.links.map((link) => `${link.source}>${link.target}`).sort()).toEqual(['A.md>B.md', 'A.md>C.md']);
    const back = localGraph(model, 'A.md', { depth: 1, incoming: true, outgoing: false, neighborLinks: false });
    expect(ids(back.nodes)).toEqual(['A.md', 'D.md']);
    const far = localGraph(model, 'A.md', { depth: 2, incoming: false, outgoing: true, neighborLinks: false });
    expect(far.nodes.some((node) => node.id === 'missing:e' || node.id === 'E.md')).toBe(true);
  });

  it('keeps neighbor links only when that option is on', () => {
    const withNeighbors = localGraph(model, 'A.md', { depth: 1, incoming: false, outgoing: true, neighborLinks: true });
    const without = localGraph(model, 'A.md', { depth: 1, incoming: false, outgoing: true, neighborLinks: false });
    expect(withNeighbors.links.some((link) => link.source === 'B.md' && link.target === 'C.md')).toBe(true);
    expect(without.links.some((link) => link.source === 'B.md' && link.target === 'C.md')).toBe(false);
  });

  it('returns nothing without a focus note', () => {
    expect(localGraph(model, null, { depth: 3, incoming: true, outgoing: true, neighborLinks: true }).nodes).toEqual([]);
  });
});

describe('creation time and timelapse', () => {
  it('reads frontmatter created, then date, then a date in the path', () => {
    expect(noteCreated('A.md', '---\ncreated: 2024-01-02\ndate: 2020-01-01\n---\n')).toEqual({ time: Date.parse('2024-01-02T00:00:00Z'), dated: true });
    expect(noteCreated('A.md', '---\ndate: 2027-04-20\n---\n').dated).toBe(true);
    expect(noteCreated('Daily Notes/2026-11-15.md', 'hello')).toEqual({ time: Date.UTC(2026, 10, 15), dated: true });
    expect(noteCreated('Welcome.md', 'no date').dated).toBe(false);
  });

  it('orders the reveal by creation time and brings tags in with their notes', () => {
    const model = buildGraph(texts({
      'Early.md': '---\ndate: 2024-01-01\n---\n\n#early [[Late]]',
      'Late.md': '---\ndate: 2024-06-01\n---\n\n#early',
      'Plain.md': 'No date'
    }), ['Early.md', 'Late.md', 'Plain.md']);
    const projected = projectGraph(model, { ...openFilter(), showTags: true, nodeSize: 1, depth: 1, incoming: true, outgoing: true, neighborLinks: true }, 'vault', null);
    const reveal = revealSchedule(projected.nodes, projected.links);
    const early = projected.nodes.find((node) => node.id === 'Early.md');
    const late = projected.nodes.find((node) => node.id === 'Late.md');
    const plain = projected.nodes.find((node) => node.id === 'Plain.md');
    const tag = projected.nodes.find((node) => node.id === 'tag:early');
    expect(early && late && plain && tag).toBeTruthy();
    expect(reveal.get('Plain.md')).toBeLessThan(reveal.get('Early.md') ?? 1);
    expect(reveal.get('Early.md')).toBeLessThan(reveal.get('Late.md') ?? 1);
    expect(reveal.get('tag:early')).toBe(reveal.get('Early.md'));
    expect(late && early && late.radius).toBeGreaterThan(0);
    expect(nodeRadius(9, 1, false)).toBeGreaterThan(nodeRadius(0, 1, false));
    expect(nodeRadius(4, 1, true)).toBeLessThan(nodeRadius(4, 1, false));
  });

  it('fades labels in as the zoom passes the threshold', () => {
    expect(labelAlpha(0.2, 0.9)).toBe(0);
    expect(labelAlpha(3, 0.2)).toBe(1);
    expect(labelAlpha(0.8, 0.4)).toBeGreaterThan(0);
    expect(labelAlpha(0.8, 0.4)).toBeLessThan(1);
  });
});

describe('graph settings', () => {
  it('falls back to defaults for empty and broken storage', () => {
    expect(parseGraphSettings(null)).toEqual(defaultGraphSettings());
    expect(parseGraphSettings('{')).toEqual(defaultGraphSettings());
    expect(parseGraphSettings('null')).toEqual(defaultGraphSettings());
  });

  it('keeps valid fields and clamps the rest', () => {
    const parsed = parseGraphSettings(JSON.stringify({
      query: 'path:Days',
      showTags: true,
      depth: 9,
      nodeSize: 50,
      groups: [{ id: 'g', query: 'tag:day', color: '#ff00aa' }, { id: 'bad', query: '', color: 'red' }],
      sections: { filters: false }
    }));
    expect(parsed.query).toBe('path:Days');
    expect(parsed.showTags).toBe(true);
    expect(parsed.depth).toBe(5);
    expect(parsed.nodeSize).toBe(2.8);
    expect(parsed.showOrphans).toBe(true);
    expect(parsed.groups[0]).toEqual({ id: 'g', query: 'tag:day', color: '#ff00aa' });
    expect(parsed.groups[1]?.color).toBe('#a78bfa');
    expect(parsed.sections.filters).toBe(false);
    expect(parsed.sections.forces).toBe(true);
    expect(normalizeGraphSettings({ linkDistance: 1, centerForce: -2 }).linkDistance).toBe(30);
    expect(normalizeGraphSettings({ centerForce: -2 }).centerForce).toBe(0);
  });
});

describe('force simulation', () => {
  it('settles a thousand nodes with finite positions', () => {
    const ids = Array.from({ length: 1000 }, (_, index) => `n${index}`);
    const links = ids.slice(1).map((id, index) => ({ source: ids[index] ?? id, target: id }));
    for (let index = 0; index < ids.length; index += 11) {
      links.push({ source: ids[index] ?? 'n0', target: ids[(index + 40) % ids.length] ?? 'n0' });
    }
    const sim = new GraphSimulation();
    const forces = { center: 0.4, repel: 0.55, link: 0.4, linkDistance: 80 };
    sim.setModel(ids, links, forces, 1);
    const start = performance.now();
    for (let step = 0; step < 12; step++) sim.tick();
    expect(performance.now() - start).toBeLessThan(700);
    for (const node of sim.nodes()) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
    const kept = sim.nodes()[0]?.x;
    sim.setModel(ids, links, forces, 0.2);
    expect(sim.nodes()[0]?.x).toBe(kept);
    sim.drag('n0', 12, 24);
    expect(sim.nodes().find((node) => node.id === 'n0')?.fx).toBe(12);
    sim.release('n0');
    expect(sim.nodes().find((node) => node.id === 'n0')?.fx).toBeNull();
    sim.stop();
  });
});

function openFilter() {
  return {
    query: '',
    showTags: true,
    showAttachments: true,
    existingFilesOnly: false,
    showOrphans: true
  };
}

describe('graph levels and selection highlights', () => {
  const model = buildGraph(texts({
    'Root.md': '[[B]] [[A]] #shared',
    'A.md': '[[C]] [[B]]',
    'B.md': '[[C]] [[D]]',
    'C.md': '[[Root]]',
    'D.md': 'An endpoint',
    'Backlink.md': '[[Root]]',
    'Disconnected.md': '#shared [[Missing]]'
  }));
  const outgoing = { incoming: false, outgoing: true };
  const key = ({ source, target }: { source: string; target: string }) => `${source}>${target}`;

  it('keeps shortest levels in cycles and chooses equal-length routes by path', () => {
    const distance = graphDistances(model, 'Root.md', outgoing);
    expect(Object.fromEntries(distance.levels)).toEqual({
      'Root.md': 0, 'A.md': 1, 'B.md': 1, 'C.md': 2, 'D.md': 2
    });
    expect(distance.parents.get('C.md')?.node).toBe('A.md');
    const both = graphDistances(model, 'Root.md', { incoming: true, outgoing: true });
    expect(both.levels.get('C.md')).toBe(1);
    expect(both.levels.get('Backlink.md')).toBe(1);
    expect(both.levels.has('Disconnected.md')).toBe(false);
  });

  it('respects traversal direction, depth and removed links', () => {
    const near = graphDistances(model, 'Root.md', outgoing, 1);
    expect(near.levels.has('C.md')).toBe(false);
    const backward = graphDistances(model, 'Root.md', { incoming: true, outgoing: false }, 1);
    expect([...backward.levels.keys()]).toEqual(['Root.md', 'Backlink.md', 'C.md']);
    const filtered = { ...model, links: model.links.filter((edge) => edge.target !== 'C.md') };
    expect(graphDistances(filtered, 'Root.md', outgoing).levels.has('C.md')).toBe(false);
  });

  it('highlights existing peer links, the selected note’s next-level links and its trace independently', () => {
    const distances = graphDistances(model, 'Root.md', outgoing);
    const all = graphHighlight(model, distances, 'A.md', { sameLevel: true, nextLevel: true, trace: true });
    expect([...all.nodes].sort()).toEqual(['A.md', 'B.md', 'C.md', 'Root.md']);
    expect([...all.links].map(key).sort()).toEqual(['A.md>B.md', 'A.md>C.md', 'Root.md>A.md']);
    expect([...all.trace].map(key)).toEqual(['Root.md>A.md']);
    const traceOnly = graphHighlight(model, distances, 'C.md', { sameLevel: false, nextLevel: false, trace: true });
    expect([...traceOnly.links].map(key)).toEqual(['A.md>C.md', 'Root.md>A.md']);
    const unconnected = graphHighlight(model, distances, 'Disconnected.md', { sameLevel: true, nextLevel: true, trace: true });
    expect([...unconnected.nodes]).toEqual(['Disconnected.md']);
    expect(unconnected.links.size).toBe(0);
  });
});
