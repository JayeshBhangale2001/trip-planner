// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { frontmatterPrefix, pageExtensions, pageMarkdown, setPageContent } from './page-editor';
import { sanitizeRichHtml, safeEditorUrl } from './rich-html';
import { contextualPageCommands, filterPageCommands, PAGE_COMMANDS, pageSlashAt } from './editor-commands';
let editor: Editor | undefined;
afterEach(() => editor?.destroy());
function open(source: string) {
  editor = new Editor({ element: document.createElement('div'), extensions: pageExtensions() });
  setPageContent(editor, source);
  return editor;
}
describe('portable visual editor', () => {
  it('preserves frontmatter verbatim and round-trips headings, lists, tables and marks', () => {
    const source =
      '---\r\ntitle: "Keep this"\r\ntags: [work]\r\n---\r\n# Title\n\n**Bold** and *italic*\n\n- item\n- [ ] task\n\n| A | B |\n| --- | --- |\n| x | y |';
    const e = open(source);
    const saved = pageMarkdown(e, frontmatterPrefix(source));
    expect(saved.startsWith('---\r\ntitle: "Keep this"\r\ntags: [work]\r\n---\r\n')).toBe(true);
    expect(saved).toContain('**Bold**');
    expect(saved).toContain('| A');
    expect(saved).toContain('- [ ] task');
    setPageContent(e, saved);
    expect(pageMarkdown(e, frontmatterPrefix(saved))).toBe(saved);
  });
  it('never undoes the initial page load (G-06 operation-scoped undo)', () => {
    const e = open('# Title\n\nHello page');
    expect(e.can().undo()).toBe(false);
    const end = e.state.doc.content.size - 1;
    e.chain().setTextSelection(end).insertContent(' AUDITTEST').run();
    expect(e.getText()).toContain('AUDITTEST');
    expect(e.can().undo()).toBe(true);
    e.commands.undo();
    e.commands.undo();
    e.commands.undo();
    expect(e.getText()).toContain('Hello page');
    expect(e.getText()).toContain('Title');
    expect(e.can().undo()).toBe(false);
    setPageContent(e, '# Reloaded\n\nFresh body');
    expect(e.can().undo()).toBe(false);
    expect(e.getText()).toContain('Fresh body');
  });
  it('preserves Obsidian references, embeds, math, diagrams, comments and footnotes', () => {
    const source =
      '[[Note#Heading|Name]] and ![[photo.jpg|300]] $E=mc^2$\n\n$$\na+b\n$$\n\n```mermaid\ngraph LR\n A-->B\n```\n\n%% secret %%\n\nReference[^one]\n\n[^one]: source';
    const e = open(source);
    const saved = e.getMarkdown();
    for (const part of [
      '[[Note#Heading|Name]]',
      '![[photo.jpg|300]]',
      '$E=mc^2$',
      '$$\na+b\n$$',
      '```mermaid',
      '%% secret %%',
      '[^one]: source',
    ])
      expect(saved).toContain(part);
  });
  it('keeps callouts editable and unknown blocks literal', () => {
    const e = open('> [!tip] Remember\n> **Important**\n\n<script>alert(1)</script>');
    expect(e.getJSON().content?.some((n) => n.type === 'callout')).toBe(true);
    expect(e.getMarkdown()).toContain('> [!tip] Remember');
    expect(e.getMarkdown()).toContain('<script>alert(1)</script>');
    expect(e.view.dom.querySelector('script')).toBeNull();
  });
  it('round-trips rich formatting, toggles and columns as inert HTML', () => {
    const e = open('Hello');
    e.commands.selectAll();
    e.commands.toggleUnderline();
    e.commands.setColor('#dc2626');
    e.commands.setTextAlign('center');
    const saved = e.getMarkdown();
    expect(saved).toContain('<u>');
    expect(saved).toContain('text-align');
    setPageContent(e, saved);
    expect(e.getHTML()).toContain('<u>');
    expect(e.getHTML()).toContain('color:');
    e.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'pageColumns',
          attrs: { count: 2 },
          content: [0, 1].map(() => ({
            type: 'pageColumn',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Column' }] }],
          })),
        },
        {
          type: 'toggleBlock',
          attrs: { title: 'More' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Inside' }] }],
        },
      ],
    });
    const columns = e.getMarkdown();
    expect(columns).toContain('data-mindspace-columns="2"');
    expect(columns).toContain('<details');
    setPageContent(e, columns);
    expect(e.getJSON().content?.map((n) => n.type)).toEqual(
      expect.arrayContaining(['pageColumns', 'toggleBlock']),
    );
    expect(e.getText()).toContain('Inside');
  });
  it('sanitizes pasted/rendered HTML and restricts styles', () => {
    const html = sanitizeRichHtml(
      '<p style="color:red;position:fixed;background-image:url(https://bad)"><script>alert(1)</script><img src="javascript:alert(1)" onerror="alert(1)"><u>safe</u></p>',
    );
    expect(html).not.toMatch(/script|onerror|position|background-image|javascript/);
    expect(html).toContain('<u>safe</u>');
    expect(safeEditorUrl('javascript:alert(1)')).toBe(false);
    expect(safeEditorUrl('https://example.com')).toBe(true);
  });
});
describe('shared page commands', () => {
  it('offers unique commands in all categories, with multi-word search and aliases', () => {
    expect(new Set(PAGE_COMMANDS.map((c) => c.id)).size).toBe(PAGE_COMMANDS.length);
    expect(filterPageCommands('checkbox')[0].id).toBe('task');
    expect(filterPageCommands('heading 4')[0].id).toBe('h4');
    expect(new Set(PAGE_COMMANDS.map((c) => c.category)).size).toBe(7);
    expect(filterPageCommands('fitness')[0]).toMatchObject({ id: 'fitness-dashboard', category: 'Mindspace' });
    const groups = filterPageCommands('').map((command) => command.category);
    expect(groups.indexOf('Text')).toBeLessThan(groups.indexOf('Mindspace'));
    expect(groups.indexOf('Mindspace')).toBeLessThan(groups.indexOf('Media'));
    expect(filterPageCommands('doesnotexist')).toEqual([]);
  });
  it('hides table and inline commands out of context, and Turn Into lists only conversions (B-05/B-06/B-07)', () => {
    const top = contextualPageCommands('', { inTable: false, canUndo: true, canRedo: true }).map((c) => c.id);
    expect(top).not.toContain('row-after');
    expect(top).not.toContain('table-layout');
    expect(top).not.toContain('bold');
    expect(top).toContain('table');
    expect(top).toContain('paragraph');
    expect(contextualPageCommands('row', { inTable: false }).map((c) => c.id)).not.toContain('row-after');
    expect(contextualPageCommands('row', { inTable: true }).map((c) => c.id)).toContain('row-after');
    expect(contextualPageCommands('bold').map((c) => c.id)).toContain('bold');
    expect(contextualPageCommands('undo', { canUndo: false }).map((c) => c.id)).not.toContain('undo');
    const turn = contextualPageCommands('', { turnInto: true }).map((c) => c.id);
    expect(turn).toEqual(expect.arrayContaining(['paragraph', 'h2', 'bullet', 'task', 'quote', 'divider']));
    expect(turn).not.toContain('image');
    expect(turn).not.toContain('table');
    expect(turn).not.toContain('bold');
  });
  it('opens only at block start, not inside URLs or code', () => {
    expect(pageSlashAt('/')).toEqual({ query: '', offset: 0 });
    expect(pageSlashAt('  /code block')).toEqual({ query: 'code block', offset: 2 });
    expect(pageSlashAt('https://example.com')).toBeNull();
    expect(pageSlashAt('/table', true)).toBeNull();
  });
});

it('keeps a new empty page editable and does not create a phantom source block', () => {
  const e = open('');
  expect(e.state.doc.firstChild?.type.name).toBe('paragraph');
  e.commands.insertContent('First words');
  expect(e.getMarkdown()).toContain('First words');
  expect(e.getJSON().content?.some((n) => n.type === 'vaultBlock')).toBe(false);
});
it('round-trips image caption/width and media paths without serializing blob URLs', () => {
  const e = open('');
  e.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'image',
        attrs: { src: 'Attachments/My photo.png', alt: 'Photo', caption: 'Caption', width: 320 },
      },
      { type: 'vaultMedia', attrs: { path: 'Attachments/guide.pdf', kind: 'pdf' } },
    ],
  });
  const saved = e.getMarkdown();
  setPageContent(e, saved);
  expect(e.getJSON().content?.find((n) => n.type === 'image')?.attrs).toMatchObject({
    src: 'Attachments/My photo.png',
    caption: 'Caption',
    width: 320,
  });
  expect(e.getJSON().content?.find((n) => n.type === 'vaultMedia')?.attrs?.['path']).toBe(
    'Attachments/guide.pdf',
  );
  expect(saved).not.toContain('blob:');
});
it('renders and indexes styled headings, rich links, toggles and attachment URLs', async () => {
  const { renderMarkdown, extractHeadings, linkedPaths } = await import('./markdown');
  const { buildMindMap, renameNode } = await import('./mindmap');
  const source =
    '<h2 style="text-align: center">Section</h2>\n\n<p style="color:#dc2626">Hello <span data-ms-inline="[[Other]]">[[Other]]</span></p>\n\n<details open><summary>More</summary><div data-toggle-body="true"><p>Inside</p></div></details>\n\n<figure data-ms-image="true"><img src="Attachments/photo.png" alt="Photo"><figcaption>Caption</figcaption></figure>';
  const html = renderMarkdown(source, {
    files: ['Other.md', 'Attachments/photo.png'],
    lookup: (path) => (path.endsWith('.png') ? { url: 'blob:test' } : { text: '# Other' }),
  });
  expect(html).toContain('<h2');
    expect(html).toContain('id="section"');
  expect(html).toContain('class="internal-link"');
  expect(html).toContain('<details');
  expect(html).toContain('src="blob:test"');
  expect(extractHeadings(source)[0]).toMatchObject({ text: 'Section', level: 2 });
  expect(linkedPaths(source, ['Other.md', 'Attachments/photo.png'])).toContain(
    'Attachments/photo.png',
  );
  const root = buildMindMap(source, 'Note');
  expect(root.children[0].text).toBe('Section');
  expect(renameNode(source, root, root.children[0].id, 'Renamed').markdown).toContain(
    '<h2 style="text-align: center">Renamed</h2>',
  );
});
it('patches a property without destroying nested YAML, comments, CRLF or body text', async () => {
  const { patchFrontmatterProperty } = await import('./frontmatter');
  const source =
    '---\r\ntitle: Original\r\n# leave this comment\r\nnested:\r\n  child: value\r\ndescription: |\r\n  multi line text\r\n---\r\nBody\r\n';
  const edited = patchFrontmatterProperty(source, 'title', 'Changed');
  expect(edited).toContain('title: Changed\r\n# leave this comment');
  expect(edited).toContain('nested:\r\n  child: value');
  expect(edited).toContain('description: |\r\n  multi line text');
  expect(edited.endsWith('Body\r\n')).toBe(true);
  expect(patchFrontmatterProperty(edited, 'title')).not.toContain('title:');
});
it('renders a block reference to its paragraph and keeps contents links in-page', async () => {
  const { renderMarkdown } = await import('./markdown');
  const html = renderMarkdown('![[Other#^example]]', {
    files: ['Other.md'],
    lookup: () => ({ text: 'Before\n\nOnly this paragraph ^example\n\nAfter' }),
  });
  expect(html).toContain('Only this paragraph');
  expect(html).not.toContain('Before');
  expect(html).not.toContain('After');
  const toc = renderMarkdown('# Heading\n\n<!--mindspace:toc-->');
  expect(toc).toContain('class="heading-link"');
  expect(toc).not.toContain('target="_blank"');
});

it('round-trips inline formulas and database embeds as source rather than results', () => {
  const e = open('Price:: 20\n\nTotal {{= prop("Price") * 2 }}\n\n![[Trips.database.json]]');
  const saved = pageMarkdown(e, '');
  expect(saved).toContain('{{= prop("Price") * 2 }}');
  expect(saved).toContain('![[Trips.database.json]]');
  setPageContent(e, saved);
  expect(pageMarkdown(e, '')).toBe(saved);
});

it.each(['|', '\\|'])('keeps wiki aliases and directions in their table cells (%s)', pipe => {
  const source = `| Place | Km | Route |\n|---|---:|---|\n| [[India/Places/Leh.md${pipe}Leh]] | 256 | [Directions](https://www.google.com/maps/dir/?api=1) |`;
  const e = open(source);
  const cells = e.getJSON().content![0]!.content![1]!.content!;
  expect(cells).toHaveLength(3);
  expect(cells[0]!.content![0]!.content![0]!.attrs?.['source']).toBe('[[India/Places/Leh.md|Leh]]');
  expect(cells[1]!.content![0]!.content![0]!.text).toBe('256');
  expect(e.getHTML()).toContain('Directions');
  const saved = e.getMarkdown();
  setPageContent(e, saved);
  expect(e.getMarkdown()).toBe(saved);
  expect(e.getJSON().content![0]!.content![1]!.content).toHaveLength(3);
  e.commands.insertContent(source, {contentType:'markdown'});
  expect(e.getJSON().content!.filter(n=>n.type==='table')).toHaveLength(2);
});

describe('portable document table presentation',()=>{
 it('retains resized cells and row heights across Markdown save and reopen',()=>{const e=open('| Name | Cost |\n|---|---|\n| Trip | 50 |');const tr=e.state.tr;e.state.doc.descendants((n,pos)=>{if(n.type.name==='tableCell'||n.type.name==='tableHeader')tr.setNodeMarkup(pos,undefined,{...n.attrs,colwidth:[240]});if(n.type.name==='tableRow')tr.setNodeMarkup(pos,undefined,{...n.attrs,layoutHeight:90});});e.view.dispatch(tr);const saved=pageMarkdown(e,'');expect(saved).toContain('<!--mindspace:table-layout:');expect(saved).toContain('| Name');setPageContent(e,saved);const widths:number[][]=[];e.state.doc.descendants(n=>{if(n.type.name==='tableCell')widths.push(n.attrs['colwidth']);});expect(widths[0]).toEqual([240]);expect(pageMarkdown(e,'')).toBe(saved);});
 it('leaves normal GFM tables unchanged without explicit layout settings',()=>{const e=open('| A | B |\n|---|---|\n| x | y |');expect(pageMarkdown(e,'')).not.toContain('mindspace:table-layout');});
});
