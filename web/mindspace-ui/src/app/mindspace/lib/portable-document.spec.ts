import { describe, it, expect } from 'vitest';
import { promoteMarkdown } from './markdown-promotion';
import { portableDocument } from './portable-document';
import { newDocument, documentContext } from './connected-document';
import {
  createLibraryComponent,
  newComponentInstance,
  parseComponentManifest,
  publishLibraryComponent,
} from './component-library';
describe('portable rich document exports', () => {
  it('preserves rich marks, tables, ordered lists, Unicode and literal fences', () => {
    const d = promoteMarkdown(
        '# भारत\n\n**Bold** *italic* ~~strike~~ `&amp;`\n\n3. Three\n4. Four\n\n| Name | Value |\n| --- | --- |\n| A | B |\n\n```js\nconst s="```";\n```',
        'Original.md',
        'copy',
      ).document,
      b = portableDocument(d, documentContext(d));
    expect(b.markdown).toContain('**Bold**');
    expect(b.markdown).toContain('3. Three');
    expect(b.markdown).toContain('| Name | Value |');
    expect(b.markdown).toContain('````js');
    expect(b.html).toContain('<strong>Bold</strong>');
    expect(b.html).toContain('<table>');
    expect(b.html).toContain('<ol start="3">');
    expect(b.nativeJson).toContain('भारत');
  });
  it('never executes raw HTML or active URL protocols in either export', () => {
    const d = newDocument('Safe');
    d.blocks = [
      { id: 'html', type: 'html', source: '<script>alert(1)</script>' },
      { id: 'bad', type: 'link', text: 'Bad', url: ' javascript:alert(1)' },
      {
        id: 'paragraph',
        type: 'paragraph',
        rich: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Unsafe',
                  marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                },
              ],
            },
          ],
        },
      },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.html).not.toContain('<script>');
    expect(b.html).not.toContain('href="javascript:');
    expect(b.html).not.toContain('href=" javascript:');
    expect(b.manifest.notices.some((n) => n.message.includes('Unsafe URL'))).toBe(true);
    expect(JSON.parse(b.nativeJson).blocks[0].source).toContain('<script>');
  });
  it('retains interactive definitions in native JSON and labels their portable placeholders', () => {
    const d = newDocument('Interactive');
    d.blocks = [
      { id: 'b', type: 'button', text: 'Go' },
      { id: 'db', type: 'database', binding: 'places' },
      { id: 'image', type: 'image', url: 'Assets/photo.jpg', text: 'Photo' },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.markdown).toContain('[button: Go]');
    expect(b.manifest.assets).toEqual(['Assets/photo.jpg']);
    expect(b.manifest.notices.some((n) => n.type === 'assets')).toBe(true);
    expect(JSON.parse(b.nativeJson).blocks).toEqual(d.blocks);
  });
  it('exports inline expressions as inert code markers, and keeps native IDs', () => {
    const d = newDocument();
    d.blocks = [
      {
        id: 'p',
        type: 'paragraph',
        rich: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'inlineFormula',
                  attrs: { id: 'atom', expression: '"<script>alert(1)</script>"' },
                },
                { type: 'inlineButton', attrs: { id: 'button', action: 'go', label: 'Go' } },
              ],
            },
          ],
        },
      },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.markdown).toContain('` {{=');
    expect(b.html).toContain('&lt;script&gt;');
    expect(b.html).not.toContain('<script>');
    expect(b.markdown).toContain('[Action: Go]');
    expect(b.nativeJson).toContain('"id": "atom"');
  });
});

describe('literal Markdown punctuation', () => {
  it('does not turn escaped paragraph text into headings, lists or math on export', () => {
    const source = '\\# Literal heading\n\n3\\. Plain numbering\n\n\\$literal\\$';
    const d = promoteMarkdown(source, 'Original.md', 'literal').document,
      b = portableDocument(d, documentContext(d)),
      again = promoteMarkdown(b.markdown, 'Export.md', 'copy');
    expect(b.markdown).toContain('\\# Literal heading');
    expect(b.markdown).toContain('3\\. Plain numbering');
    expect(again.document.blocks.filter((b) => b.type === 'heading')).toHaveLength(1);
  });
});

describe('portable component import/export data', () => {
  const inlineDoc = () => {
    const d = newDocument('Inline components');
    d.components = [
      {
        id: 'metric',
        version: 2,
        name: 'Metric',
        source: '<Text>two</Text>',
        fallback: 'Metric unavailable',
        previous: [{ version: 1, source: '<Text>one</Text>' }],
      },
    ];
    return d;
  };
  it('exports an empty components list for an ordinary document', () => {
    const d = newDocument('Plain');
    d.blocks = [{ id: 'p', type: 'paragraph', text: 'Hello' }];
    const b = portableDocument(d, documentContext(d));
    expect(b.manifest.components).toEqual([]);
  });
  it('exports inline current and pinned previous source with fallback', () => {
    const d = inlineDoc();
    d.blocks = [
      { id: 'current', type: 'component', component: 'metric' },
      { id: 'pinned', type: 'component', component: 'metric', componentVersion: 1 },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.manifest.components).toHaveLength(2);
    expect(b.manifest.components[0]).toMatchObject({
      blockId: 'current',
      kind: 'inline',
      id: 'metric',
      version: 2,
      source: '<Text>two</Text>',
      fallback: 'Metric unavailable',
      manifest: null,
    });
    expect(b.manifest.components[0]!.pinnedVersion).toBeUndefined();
    expect(b.manifest.components[1]).toMatchObject({
      blockId: 'pinned',
      kind: 'inline',
      id: 'metric',
      version: 1,
      source: '<Text>one</Text>',
      pinnedVersion: 1,
    });
    expect(b.markdown).toContain('[component: metric]');
    expect(b.html).toContain('[component: metric]');
    expect(b.html).not.toContain('<Text>two</Text>');
  });
  it('records notices instead of inventing inline source for missing definitions and pins', () => {
    const d = inlineDoc();
    d.blocks = [
      { id: 'ghost', type: 'component', component: 'ghost' },
      { id: 'evicted', type: 'component', component: 'metric', componentVersion: 99 },
    ];
    const b = portableDocument(d, documentContext(d));
    expect(b.manifest.components).toEqual([]);
    expect(
      b.manifest.notices.some(
        (n) => n.id === 'ghost' && n.type === 'component' && n.message.includes('ghost'),
      ),
    ).toBe(true);
    expect(
      b.manifest.notices.some(
        (n) => n.id === 'evicted' && n.type === 'component' && n.message.includes('99'),
      ),
    ).toBe(true);
  });
  it('walks components nested in columns and excludes trash blocks', () => {
    const d = inlineDoc();
    d.blocks = [
      {
        id: 'cols',
        type: 'columns',
        children: [{ id: 'nested', type: 'component', component: 'metric' }],
      },
    ];
    d.trash = [{ id: 'trashed', type: 'component', component: 'metric' }];
    const b = portableDocument(d, documentContext(d));
    expect(b.manifest.components.map((c) => c.blockId)).toEqual(['nested']);
  });
  const libraryFiles = (pinned = false) => {
    const original = createLibraryComponent('metric', 'Metric'),
      def = publishLibraryComponent(original, {
        ...original,
        source: '<Text>New</Text>',
        properties: [],
      }),
      instance = newComponentInstance('inst-1', def.id);
    if (pinned) instance.componentVersion = 1;
    return {
      def,
      instance,
      files: {
        'Components/Metric.component.json': JSON.stringify(def),
        'Components/Instance.component-instance.json': JSON.stringify(instance),
      },
    };
  };
  const libraryDoc = () => {
    const d = newDocument('Library components');
    d.blocks = [
      {
        id: 'lib',
        type: 'component',
        instancePath: 'Components/Instance.component-instance.json',
      },
    ];
    return d;
  };
  it('exports a library manifest and resolved source when vault files are supplied', () => {
    const { def, files } = libraryFiles(),
      d = libraryDoc(),
      b = portableDocument(d, documentContext(d), files),
      entry = b.manifest.components[0]!;
    expect(b.manifest.components).toHaveLength(1);
    expect(entry).toMatchObject({
      blockId: 'lib',
      kind: 'library',
      id: 'metric',
      version: 2,
      source: '<Text>New</Text>',
      instancePath: 'Components/Instance.component-instance.json',
      definitionPath: 'Components/Metric.component.json',
    });
    expect(entry.pinnedVersion).toBeUndefined();
    expect(def.version).toBe(2);
    expect(entry.manifest).not.toBeNull();
    expect(parseComponentManifest(JSON.stringify(entry.manifest))).toMatchObject({
      id: 'metric',
      version: 2,
      versions: [2, 1],
    });
  });
  it('exports the pinned previous library source with the current definition manifest', () => {
    const { def, files } = libraryFiles(true),
      d = libraryDoc(),
      b = portableDocument(d, documentContext(d), files),
      entry = b.manifest.components[0]!;
    expect(entry.version).toBe(1);
    expect(entry.source).toBe(def.previous[0]!.source);
    expect(entry.pinnedVersion).toBe(1);
    expect(entry.manifest).toMatchObject({ id: 'metric', version: 2, versions: [2, 1] });
  });
  it('still exports a disabled definition manifest and source as data', () => {
    const { def, instance } = libraryFiles(),
      disabled = { ...def, disabled: true },
      files = {
        'Components/Metric.component.json': JSON.stringify(disabled),
        'Components/Instance.component-instance.json': JSON.stringify(instance),
      },
      d = libraryDoc(),
      b = portableDocument(d, documentContext(d), files);
    expect(b.manifest.components).toHaveLength(1);
    expect(b.manifest.components[0]!.manifest).toMatchObject({ id: 'metric', disabled: true });
  });
  it('stays backward compatible without files: notice, placeholder, no throw', () => {
    const d = libraryDoc(),
      b = portableDocument(d, documentContext(d));
    expect(b.manifest.components).toEqual([]);
    expect(
      b.manifest.notices.some(
        (n) => n.type === 'component' && n.message.includes('vault files were not supplied'),
      ),
    ).toBe(true);
    expect(b.markdown).toContain('[component: Components/Instance');
    expect(b.html).toContain('[component: Components/Instance.component-instance.json]');
  });
  it('records notices for a missing instance file and a missing definition', () => {
    const missingInstance = portableDocument(libraryDoc(), documentContext(libraryDoc()), {});
    expect(missingInstance.manifest.components).toEqual([]);
    expect(
      missingInstance.manifest.notices.some((n) => n.message.includes('missing from the supplied')),
    ).toBe(true);
    const { instance } = libraryFiles(),
      d = libraryDoc(),
      missingDef = portableDocument(d, documentContext(d), {
        'Components/Instance.component-instance.json': JSON.stringify(instance),
      });
    expect(missingDef.manifest.components).toEqual([]);
    expect(
      missingDef.manifest.notices.some((n) => n.message.includes('missing or malformed')),
    ).toBe(true);
  });
});
