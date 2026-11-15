import { describe, expect, it } from 'vitest';
import {
  activateNode,
  activationForClick,
  addChildNode,
  addSiblingNode,
  buildMindMap,
  canReparent,
  deleteMindNode,
  nodeAtLine,
  renameNode,
  renderMindInline,
  reparentMindNode,
  type MindNode
} from './mindmap';

const source = [
  '---',
  'title: Trip',
  '---',
  '# Trip',
  '',
  '## Pack',
  '- boots',
  '- **warm** jacket',
  '',
  '## Route',
  '- See [[Manali|the pass]]',
  '- [Map](https://example.com/map)',
  '- notes about [the map](https://example.com/map) tomorrow',
  ''
].join('\n');

function tree(): MindNode {
  return buildMindMap(source, 'Trip');
}

function byText(root: MindNode, text: string): MindNode {
  const found = flatten(root).find((node) => node.text === text);
  if (!found) throw new Error(`No node with text ${text}`);
  return found;
}

function flatten(node: MindNode): MindNode[] {
  return [node, ...node.children.flatMap((child) => flatten(child))];
}

describe('click to navigate', () => {
  it('jumps to the heading or list line in the note', () => {
    const root = tree();
    const pack = byText(root, 'Pack');
    const boots = byText(root, 'boots');
    expect(pack.line).toBe(6);
    expect(activateNode(pack, false)).toEqual({ type: 'source', line: 6, target: '', heading: 'Pack', split: false });
    expect(activateNode(boots, false)).toMatchObject({ type: 'source', line: 7, split: false });
    expect(nodeAtLine(root, 8)?.text).toBe('warm jacket');
    expect(nodeAtLine(root, 5)?.kind).toBe('root');
  });

  it('opens a node that is a wikilink or contains one', () => {
    const root = tree();
    const link = byText(root, 'See the pass');
    expect(activateNode(link, false)).toEqual({
      type: 'note',
      line: link.line,
      target: 'Manali',
      heading: undefined,
      split: false
    });
    const heading = buildMindMap('# Trip\n\n## Read [[Day 1#Plan|the plan]]\n', 'Trip');
    expect(activateNode(byText(heading, 'Read the plan'), false)).toMatchObject({
      type: 'note',
      target: 'Day 1',
      heading: 'Plan'
    });
  });

  it('asks for a split on Ctrl/Cmd-click and opens external links in their own way', () => {
    const root = tree();
    const pack = byText(root, 'Pack');
    expect(activationForClick(pack, { split: true }).split).toBe(true);
    expect(activateNode(pack, true)).toMatchObject({ type: 'source', line: 6, split: true });

    const map = byText(root, 'Map');
    expect(activateNode(map, false)).toMatchObject({ type: 'external', href: 'https://example.com/map' });

    const prose = byText(root, 'notes about the map tomorrow');
    expect(activateNode(prose, false).type).toBe('source');
    expect(activationForClick(prose, { split: false, linkIndex: 0 })).toMatchObject({
      type: 'external',
      href: 'https://example.com/map'
    });
  });

  it('renders bold, italic, code, links, tags, and inline math inside a node', () => {
    const rendered = renderMindInline('**bold** *note* `code` [[Day 1]] [site](https://example.com) #trip $E = mc^2$');
    expect(rendered.html).toContain('<strong>bold</strong>');
    expect(rendered.html).toContain('<em>note</em>');
    expect(rendered.html).toContain('<code>code</code>');
    expect(rendered.html).toContain('class="internal-link"');
    expect(rendered.html).toContain('data-href="https://example.com"'.replace('data-href', 'href'));
    expect(rendered.html).toContain('class="mind-tag">#trip</span>');
    expect(rendered.html).toContain('katex');
    expect(rendered.text).toContain('bold');
    expect(rendered.html).not.toContain('<script');
    expect(renderMindInline('<img src=x onerror=alert(1)>').html).toContain('&lt;img');
  });
});

describe('markdown write-back', () => {
  it('renames a heading and keeps the task marker', () => {
    const root = tree();
    const renamed = renameNode(source, root, byText(root, 'Pack').id, 'Gear');
    expect(renamed.markdown).toContain('## Gear');
    expect(renamed.markdown).not.toContain('## Pack');
    expect(renamed.markdown.startsWith('---\ntitle: Trip\n---\n')).toBe(true);
    expect(buildMindMap(renamed.markdown, 'Trip').children.map((node) => node.text)).toContain('Gear');

    const tasks = buildMindMap('# Trip\n\n- [ ] boots\n', 'Trip');
    const next = renameNode('# Trip\n\n- [ ] boots\n', tasks, byText(tasks, 'boots').id, 'socks');
    expect(next.markdown).toContain('- [ ] socks');
  });

  it('adds a child under a list and a sibling after a heading item', () => {
    const root = tree();
    const child = addChildNode(source, root, byText(root, 'boots').id);
    expect(child.markdown).toContain('- boots\n  - New node\n- **warm** jacket');
    const childTree = buildMindMap(child.markdown, 'Trip');
    expect(byText(childTree, 'boots').children.map((node) => node.text)).toEqual(['New node']);

    const sibling = addSiblingNode(source, root, byText(root, 'warm jacket').id);
    expect(sibling.markdown).toContain('- **warm** jacket\n- New node\n');
    const siblingTree = buildMindMap(sibling.markdown, 'Trip');
    expect(byText(siblingTree, 'Pack').children.map((node) => node.text)).toEqual(['boots', 'warm jacket', 'New node']);
  });

  it('deletes a branch and writes the remaining note', () => {
    const root = tree();
    const removed = deleteMindNode(source, root, byText(root, 'Route').id);
    expect(removed.markdown).not.toContain('## Route');
    expect(removed.markdown).not.toContain('[[Manali|the pass]]');
    expect(removed.markdown).toContain('## Pack');
    expect(removed.markdown).toContain('- boots');
    const next = buildMindMap(removed.markdown, 'Trip');
    expect(next.children.map((node) => node.text)).toEqual(['Pack']);
  });

  it('reparents a branch under another heading and shifts its level', () => {
    const root = tree();
    const pack = byText(root, 'Pack');
    const route = byText(root, 'Route');
    expect(canReparent(root, pack.id, route.id)).toBe(true);
    expect(canReparent(root, pack.id, byText(root, 'boots').id)).toBe(false);
    const moved = reparentMindNode(source, root, pack.id, route.id);
    expect(moved.markdown).toMatch(/^## Route$/m);
    expect(moved.markdown).toMatch(/^### Pack$/m);
    expect(moved.markdown).not.toMatch(/^## Pack$/m);
    const next = buildMindMap(moved.markdown, 'Trip');
    const routeNode = byText(next, 'Route');
    expect(routeNode.children.map((node) => node.text)).toContain('Pack');
    expect(byText(next, 'Pack').children.map((node) => node.text)).toEqual(['boots', 'warm jacket']);
    expect(moved.markdown.startsWith('---\ntitle: Trip\n---\n')).toBe(true);
  });

  it('turns a heading into a nested list when it is dropped on a list item', () => {
    const note = '# Trip\n\n## Route\n- walk\n\n## Pack\n- boots\n';
    const root = buildMindMap(note, 'Trip');
    const moved = reparentMindNode(note, root, byText(root, 'Pack').id, byText(root, 'walk').id);
    expect(moved.markdown).toContain('- walk\n  - Pack\n    - boots');
    const next = buildMindMap(moved.markdown, 'Trip');
    expect(byText(next, 'walk').children.map((node) => node.text)).toEqual(['Pack']);
    expect(byText(next, 'Pack').kind).toBe('list');
  });
});
