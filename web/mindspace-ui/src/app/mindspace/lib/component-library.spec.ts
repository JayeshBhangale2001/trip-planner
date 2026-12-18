import { describe, it, expect } from 'vitest';
import {
  componentManifest,
  componentManifests,
  componentTemplate,
  componentTemplates,
  instantiateComponentTemplate,
  parseComponentTemplateFile,
  componentRegistry,
  createLibraryComponent,
  lastWorkingVersion,
  newComponentInstance,
  parseComponentFile,
  pinComponentInstance,
  publishLibraryComponent,
  repairComponentInstance,
  resolveComponentInstance,
  parseComponentManifest,
  rollbackLibraryComponent,
  unpinComponentInstance,
} from './component-library';
import { newDocument, parseDocument, serializeDocument } from './connected-document';
import { renderMarkdown } from './markdown';
import { rewriteConnectedReferences } from './connected-references';

describe('component library contract', () => {
  const original = () => createLibraryComponent('metric', 'Metric');
  it('renders typed defaults and independent instance overrides without modifying the definition', () => {
    const d = original(),
      a = newComponentInstance('a', d.id),
      b = newComponentInstance('b', d.id);
    a.props['Value'] = 42;
    expect(resolveComponentInstance(d, a).values['Value']).toBe(42);
    expect(resolveComponentInstance(d, b).values['Value']).toBe(0);
    expect(d.properties.find((p) => p.name === 'Value')!.default).toBe(0);
  });
  it('binds explicitly to reactive context properties', () => {
    const d = original(),
      i = newComponentInstance('a', d.id);
    i.bindings['Value'] = 'Count';
    expect(resolveComponentInstance(d, i, { Count: 2 }).values['Value']).toBe(2);
    expect(resolveComponentInstance(d, i, { Count: 3 }).values['Value']).toBe(3);
    expect(() => resolveComponentInstance(d, i, {})).toThrow(/Missing/);
    expect(() => resolveComponentInstance(d, i, { Count: 'two' })).toThrow(/Invalid value/);
  });
  it('pins source and schema together while unpinned instances follow publication', () => {
    const d = original(),
      i = newComponentInstance('a', d.id);
    i.componentVersion = 1;
    const next = publishLibraryComponent(d, { ...d, source: '<Text>New</Text>', properties: [] });
    expect(resolveComponentInstance(next, i).source).toBe(d.source);
    expect(resolveComponentInstance(next, i).values['Value']).toBe(0);
    delete i.componentVersion;
    expect(resolveComponentInstance(next, i).source).toBe('<Text>New</Text>');
    expect(d.version).toBe(1);
    expect(next.version).toBe(2);
  });
  it('retains five snapshots and reports unavailable pins explicitly', () => {
    let d = original();
    const i = newComponentInstance('a', d.id);
    i.componentVersion = 1;
    for (let n = 0; n < 6; n++)
      d = publishLibraryComponent(d, { ...d, source: `<Text>${n}</Text>` });
    expect(d.previous).toHaveLength(5);
    expect(() => resolveComponentInstance(d, i)).toThrow(/Pinned version/);
  });
  it('rolls back to a retained version as a new reversible publication', () => {
    const d0 = original();
    const pinned = newComponentInstance('pinned', d0.id);
    pinned.componentVersion = 1;
    const unpinned = newComponentInstance('follow', d0.id);
    let d = publishLibraryComponent(d0, {
      ...d0,
      name: 'Second',
      source: '<Text>Second</Text>',
      properties: [],
    });
    d = publishLibraryComponent(d, {
      ...d,
      name: 'Third',
      source: '<Text>Third</Text>',
      properties: [],
    });
    expect(d.version).toBe(3);
    const rolled = rollbackLibraryComponent(d, 1);
    expect(rolled.version).toBe(4);
    expect(rolled.source).toBe(d0.source);
    expect(rolled.properties).toEqual(d0.properties);
    expect(rolled.name).toBe('Third');
    expect(rolled.fallback).toBe(d.fallback);
    expect(rolled.disabled).toBe(d.disabled);
    expect(rolled.previous[0]).toEqual(
      expect.objectContaining({ version: 3, source: '<Text>Third</Text>' }),
    );
    expect(rolled.previous.map((v) => v.version)).toContain(1);
    expect(resolveComponentInstance(rolled, unpinned).source).toBe(d0.source);
    expect(resolveComponentInstance(rolled, unpinned).values['Value']).toBe(0);
    expect(resolveComponentInstance(rolled, pinned).source).toBe(d0.source);
    const restored = rollbackLibraryComponent(rolled, 3);
    expect(restored.version).toBe(5);
    expect(restored.source).toBe('<Text>Third</Text>');
    expect(resolveComponentInstance(restored, unpinned).source).toBe('<Text>Third</Text>');
    expect(resolveComponentInstance(restored, pinned).source).toBe(d0.source);
  });
  it('rejects rollback to the current or an unavailable version', () => {
    const d = publishLibraryComponent(original(), {
      ...original(),
      source: '<Text>New</Text>',
      properties: [],
    });
    expect(() => rollbackLibraryComponent(d, d.version)).toThrow(/already/);
    expect(() => rollbackLibraryComponent(d, 999)).toThrow(/unavailable/);
    expect(() => rollbackLibraryComponent(d, 0)).toThrow(/unavailable/);
    expect(() => rollbackLibraryComponent(d, 1.5)).toThrow(/unavailable/);
    expect(() => rollbackLibraryComponent(original(), 1)).toThrow(/already/);
  });
  it('pins an instance to a retained version without mutating the original', () => {
    const d0 = original();
    const i = newComponentInstance('a', d0.id);
    i.props['Value'] = 7;
    const atCurrent = pinComponentInstance(i, d0);
    expect(atCurrent.componentVersion).toBe(1);
    expect(atCurrent).not.toBe(i);
    expect(i.componentVersion).toBeUndefined();
    const d = publishLibraryComponent(d0, { ...d0, source: '<Text>New</Text>', properties: [] });
    expect(resolveComponentInstance(d, atCurrent).source).toBe(d0.source);
    expect(resolveComponentInstance(d, atCurrent).values['Value']).toBe(7);
    const pinnedOld = pinComponentInstance(i, d, 1);
    expect(resolveComponentInstance(d, pinnedOld).values['Value']).toBe(7);
    expect(() => resolveComponentInstance(d, i)).toThrow(/no longer declared/);
  });
  it('rejects pins to unavailable, invalid or incompatible versions', () => {
    const d0 = original();
    const d = publishLibraryComponent(d0, { ...d0, source: '<Text>New</Text>', properties: [] });
    const i = newComponentInstance('a', d.id);
    i.props['Value'] = 1;
    expect(() => pinComponentInstance(i, d, 999)).toThrow(/Pinned version/);
    expect(() => pinComponentInstance(i, d, 0)).toThrow(/Pinned version/);
    expect(() => pinComponentInstance(i, d, 1.5)).toThrow(/Pinned version/);
    expect(() => pinComponentInstance(i, d, 2)).toThrow(/no longer declared/);
    expect(() => pinComponentInstance({ ...i, definition: 'wrong' }, d, 1)).toThrow(/identity/);
    const bare = newComponentInstance('bare', d.id);
    expect(() => pinComponentInstance(bare, { ...d, source: '<Unknown/>' }, 2)).toThrow(
      /Pinned version/,
    );
  });
  it('unpins an instance so it follows the latest publication again', () => {
    const d0 = original();
    const i = newComponentInstance('a', d0.id);
    i.componentVersion = 1;
    const d = publishLibraryComponent(d0, { ...d0, source: '<Text>New</Text>', properties: [] });
    const unpinned = unpinComponentInstance(i);
    expect(unpinned.componentVersion).toBeUndefined();
    expect(unpinned).not.toBe(i);
    expect(i.componentVersion).toBe(1);
    expect(resolveComponentInstance(d, unpinned).source).toBe('<Text>New</Text>');
    expect(resolveComponentInstance(d, i).source).toBe(d0.source);
  });
  it('finds the last working version, skipping invalid or incompatible releases', () => {
    const d0 = original();
    const d = publishLibraryComponent(d0, { ...d0, source: '<Text>New</Text>', properties: [] });
    expect(lastWorkingVersion(d)?.version).toBe(2);
    expect(lastWorkingVersion({ ...d, source: '<Unknown/>' })?.version).toBe(1);
    const i = newComponentInstance('a', d.id);
    i.props['Value'] = 3;
    expect(lastWorkingVersion(d, i)?.version).toBe(1);
    expect(lastWorkingVersion(d, i)?.source).toBe(d0.source);
    const orphan = newComponentInstance('orphan', d.id);
    orphan.props['Missing'] = 1;
    expect(lastWorkingVersion(d, orphan)).toBeUndefined();
    expect(() => lastWorkingVersion(d, { ...i, definition: 'wrong' })).toThrow(/identity/);
  });
  it('repairs an evicted or incompatible pin to the last working version', () => {
    let d = original();
    const evicted = newComponentInstance('evicted', d.id);
    evicted.componentVersion = 1;
    evicted.props['Value'] = 5;
    for (let n = 0; n < 6; n++)
      d = publishLibraryComponent(d, { ...d, source: `<Text>${n}</Text>` });
    expect(() => resolveComponentInstance(d, evicted)).toThrow(/Pinned version/);
    const repaired = repairComponentInstance(evicted, d);
    expect(repaired.componentVersion).toBe(d.version);
    expect(resolveComponentInstance(d, repaired).values['Value']).toBe(5);
    expect(evicted.componentVersion).toBe(1);
    const d0 = original();
    const i = newComponentInstance('a', d0.id);
    i.props['Value'] = 9;
    const slim = publishLibraryComponent(d0, {
      ...d0,
      source: '<Text>Slim</Text>',
      properties: [],
    });
    const fixed = repairComponentInstance(i, slim);
    expect(fixed.componentVersion).toBe(1);
    expect(resolveComponentInstance(slim, fixed).values['Value']).toBe(9);
    const ok = pinComponentInstance(i, d0);
    const again = repairComponentInstance(ok, d0);
    expect(again).toEqual(ok);
    expect(again).not.toBe(ok);
    const orphan = newComponentInstance('orphan', slim.id);
    orphan.props['Missing'] = 1;
    expect(() => repairComponentInstance(orphan, slim)).toThrow(/No working/);
  });
  it('derives a manifest with prop schemas, versions and last-working version', () => {
    const d0 = original();
    const m1 = componentManifest(d0);
    expect(m1).toEqual({
      schemaVersion: 1,
      kind: 'mindspace-component-manifest',
      id: 'metric',
      name: 'Metric',
      runtime: 'declarative-react-1',
      version: 1,
      disabled: false,
      fallback: 'Component unavailable',
      properties: d0.properties,
      versions: [1],
      lastWorkingVersion: 1,
      sourceLength: d0.source.length,
      presentation: { sizing: 'auto', minHeight: 0, focusable: false, accessibleLabel: 'Metric' },
    });
    const d = publishLibraryComponent(d0, { ...d0, source: '<Text>New</Text>', properties: [] });
    const m = componentManifest(d);
    expect(m.version).toBe(2);
    expect(m.versions).toEqual([2, 1]);
    expect(m.lastWorkingVersion).toBe(2);
    expect(m.properties).toEqual([]);
    expect(parseComponentManifest(JSON.stringify(m))).toEqual(m);
    m.properties.push({ name: 'Extra', type: 'text', default: 'x' });
    expect(d.properties).toEqual([]);
    expect(componentManifest({ ...d, disabled: true }).disabled).toBe(true);
  });
  it('rejects malformed manifests instead of trusting them at import', () => {
    const good = componentManifest(original());
    const bad: unknown[] = [
      { ...good, kind: 'other' },
      { ...good, name: '' },
      { ...good, version: 0 },
      { ...good, versions: [2, 1] },
      { ...good, versions: [1, 1] },
      { ...good, versions: [1, 2] },
      { ...good, versions: [] },
      { ...good, lastWorkingVersion: 9 },
      { ...good, properties: [{ name: 'X', type: 'number', default: 'x' }] },
      {
        ...good,
        properties: [
          { name: 'X', type: 'text', default: 'a' },
          { name: 'X', type: 'text', default: 'b' },
        ],
      },
      { ...good, sourceLength: -1 },
      { ...good, presentation: { sizing: 'huge' } },
      { ...good, presentation: { minHeight: 2001 } },
      { ...good, presentation: { minHeight: 1.5 } },
      { ...good, presentation: { focusable: 'yes' } },
      { ...good, presentation: { accessibleLabel: 42 } },
      { ...good, presentation: { tabIndex: 0 } },
    ];
    for (const value of bad)
      expect(() => parseComponentManifest(JSON.stringify(value))).toThrow(/manifest/);
    expect(() => parseComponentManifest('{')).toThrow(/manifest/);
  });
  it('accepts a legacy manifest without presentation and applies the defaults', () => {
    const good = componentManifest(original());
    const legacy = { ...good } as Record<string, unknown>;
    delete legacy['presentation'];
    expect(parseComponentManifest(JSON.stringify(legacy))).toEqual({
      ...good,
      presentation: { sizing: 'auto', minHeight: 0, focusable: false, accessibleLabel: '' },
    });
  });
  it('validates accessible sizing/focus presentation and carries it through publish and resolve', () => {
    const d0 = {
      ...original(),
      presentation: {
        sizing: 'wide' as const,
        minHeight: 120,
        focusable: true,
        accessibleLabel: '  Sales metric  ',
      },
    };
    const parsed = parseComponentFile(JSON.stringify(d0)) as typeof d0;
    const i = newComponentInstance('a', parsed.id);
    expect(resolveComponentInstance(parsed, i).presentation).toEqual({
      sizing: 'wide',
      minHeight: 120,
      focusable: true,
      accessibleLabel: 'Sales metric',
    });
    expect(componentManifest(parsed).presentation).toEqual(
      resolveComponentInstance(parsed, i).presentation,
    );
    expect(resolveComponentInstance(original(), newComponentInstance('b', 'metric')).presentation).toEqual({
      sizing: 'auto',
      minHeight: 0,
      focusable: false,
      accessibleLabel: 'Metric',
    });
    const republished = publishLibraryComponent(parsed, {
      name: parsed.name,
      source: '<Text>New</Text>',
      properties: [],
      fallback: parsed.fallback,
      disabled: parsed.disabled,
    });
    expect(republished.presentation).toEqual(parsed.presentation);
    const replaced = publishLibraryComponent(republished, {
      ...republished,
      presentation: { sizing: 'compact' },
    });
    expect(resolveComponentInstance(replaced, newComponentInstance('c', replaced.id)).presentation).toEqual({
      sizing: 'compact',
      minHeight: 0,
      focusable: false,
      accessibleLabel: 'Metric',
    });
    const invalid: unknown[] = [
      { sizing: 'huge' },
      { minHeight: -1 },
      { minHeight: 2001 },
      { minHeight: 1.5 },
      { focusable: 'yes' },
      { accessibleLabel: 'x'.repeat(201) },
      { accessibleLabel: 42 },
      { onClick: 'run' },
      'wide',
    ];
    for (const presentation of invalid)
      expect(() =>
        parseComponentFile(JSON.stringify({ ...original(), presentation })),
      ).toThrow(/presentation/);
  });
  it('exports reusable templates and instantiates independent typed instances from them', () => {
    const d = { ...original(), presentation: { sizing: 'compact' as const, focusable: true } };
    const t = componentTemplate(d, 'metric-card', 'Metric card');
    expect(t).toEqual(
      expect.objectContaining({
        kind: 'mindspace-component-template',
        id: 'metric-card',
        definition: 'metric',
        version: 1,
        bindings: {},
        presentation: { sizing: 'compact', minHeight: 0, focusable: true, accessibleLabel: 'Metric' },
      }),
    );
    expect(t.props).toEqual({ Title: 'Metric', Value: 0, Description: 'Configure this component or edit its JSX.' });
    expect(parseComponentTemplateFile(JSON.stringify(t))).toEqual(t);
    const a = instantiateComponentTemplate(t, 'a', {
      props: { Value: 5 },
      bindings: { Value: 'Count' },
    });
    expect(a).toEqual(
      expect.objectContaining({ definition: 'metric', componentVersion: 1, disabled: false }),
    );
    expect(resolveComponentInstance(d, a, { Count: 9 }).values['Value']).toBe(9);
    expect(resolveComponentInstance(d, a, { Count: 9 }).presentation.sizing).toBe('compact');
    a.props['Value'] = 7;
    expect(t.props['Value']).toBe(0);
    const b = instantiateComponentTemplate(t, 'b');
    expect(b.props).toEqual(t.props);
    expect(b.props).not.toBe(t.props);
    const published = publishLibraryComponent(d, { ...d, source: '<Text>New</Text>', properties: [] });
    const oldTemplate = componentTemplate(published, 'old-metric', 'Old metric', 1);
    const pinned = instantiateComponentTemplate(oldTemplate, 'pinned');
    expect(resolveComponentInstance(published, pinned).source).toBe(d.source);
    expect(() => componentTemplate(d, 'bad id!')).toThrow(/template identity/);
    expect(() => componentTemplate(published, 'future', 'Future', 999)).toThrow(/unavailable/);
    expect(() => instantiateComponentTemplate(t, 'x', { props: { Missing: 1 } })).toThrow(/Undeclared/);
    expect(() => instantiateComponentTemplate(t, 'x', { props: { Value: 'five' } })).toThrow(/Invalid value/);
    expect(() => instantiateComponentTemplate(t, 'x', { bindings: { Missing: 'Count' } })).toThrow(/Undeclared/);
    expect(() => instantiateComponentTemplate(t, 'x', { context: '../Outside.mindpage.json' })).toThrow();
    const bad: unknown[] = [
      { ...t, kind: 'other' },
      { ...t, props: { Value: 'five' } },
      { ...t, props: { Missing: 1 } },
      { ...t, presentation: { sizing: 'huge' } },
      { ...t, version: 0 },
    ];
    for (const value of bad)
      expect(() => parseComponentTemplateFile(JSON.stringify(value))).toThrow(/template/);
  });
  it('lists component templates with paths and keeps malformed files as errors', () => {
    const d = original();
    const t = componentTemplate(d, 'metric-card', 'Metric card');
    const listed = componentTemplates({
      'Templates/Metric.component-template.json': JSON.stringify(t),
      'Templates/Broken.component-template.json': '{',
      'Widgets/Metric.component.json': JSON.stringify(d),
    });
    expect(listed.templates.map((x) => x.id)).toEqual(['metric-card']);
    expect(listed.templates[0]!.path).toBe('Templates/Metric.component-template.json');
    expect(listed.errors).toHaveLength(1);
    expect(listed.errors[0]!.path).toBe('Templates/Broken.component-template.json');
  });
  it('lists registry manifests with paths and keeps malformed files as errors', () => {
    const d = original();
    const other = createLibraryComponent('alpha', 'Alpha');
    const listed = componentManifests({
      'Widgets/Metric.component.json': JSON.stringify(d),
      'Widgets/Alpha.component.json': JSON.stringify(other),
      'Widgets/Broken.component.json': '{',
    });
    expect(listed.manifests.map((m) => m.id)).toEqual(['alpha', 'metric']);
    expect(listed.manifests[1]!.path).toBe('Widgets/Metric.component.json');
    expect(listed.errors).toHaveLength(1);
    expect(listed.errors[0]!.path).toBe('Widgets/Broken.component.json');
    expect(listed.manifests.every((m) => parseComponentManifest(JSON.stringify(m)))).toBe(true);
  });
  it('resolves identity after definition moves and rejects duplicate identities', () => {
    const d = original(),
      source = JSON.stringify(d);
    expect(componentRegistry({ 'Moved/Card.component.json': source }).definitions[d.id]!.path).toBe(
      'Moved/Card.component.json',
    );
    const duplicate = componentRegistry({
      'A.component.json': source,
      'B.component.json': source,
      'C.component.json': source,
    });
    expect(duplicate.definitions[d.id]).toBeUndefined();
    expect(duplicate.errors).toHaveLength(3);
  });
  it('reports malformed files without hiding other definitions', () => {
    const r = componentRegistry({
      'Broken.component.json': '{',
      'Good.component.json': JSON.stringify(original()),
    });
    expect(r.errors).toHaveLength(1);
    expect(r.definitions['metric']).toBeTruthy();
  });
  it.each(['__proto__', 'constructor', 'prototype'])(
    'rejects reserved identities and prop names %s',
    (name) => {
      const d = original();
      expect(() => parseComponentFile(JSON.stringify({ ...d, id: name }))).toThrow();
      expect(() =>
        parseComponentFile(
          JSON.stringify({ ...d, properties: [{ name, type: 'number', default: 0 }] }),
        ),
      ).toThrow();
    },
  );
  it.each([
    '<script>alert(1)</script>',
    '<Card onClick="run"/>',
    '<Unknown/>',
    '<Text>{globalThis.process.exit()}</Text>',
  ])('rejects unsupported executable source %s', (source) => {
    expect(() => parseComponentFile(JSON.stringify({ ...original(), source }))).toThrow();
  });
  it.each([
    '<Text>{prop("Missing")}</Text>',
    '<Value property="Missing"/>',
    '<Text>{unknownFunction()}</Text>',
  ])('rejects undeclared values before publication: %s', (source) => {
    expect(() => parseComponentFile(JSON.stringify({ ...original(), source }))).toThrow();
  });
  it('supports ordinary identities that shadow Object prototype names', () => {
    const d = createLibraryComponent('toString');
    expect(
      componentRegistry({ 'C.component.json': JSON.stringify(d) }).definitions['toString']!
        .definition.id,
    ).toBe('toString');
  });
  it('rejects mismatched defaults, oversized sources and invalid version history', () => {
    const d = original();
    expect(() =>
      parseComponentFile(
        JSON.stringify({ ...d, properties: [{ name: 'X', type: 'number', default: 'x' }] }),
      ),
    ).toThrow();
    expect(() =>
      parseComponentFile(JSON.stringify({ ...d, source: 'x'.repeat(100001) })),
    ).toThrow();
    expect(() =>
      parseComponentFile(JSON.stringify({ ...d, previous: [{ ...d, version: 1 }] })),
    ).toThrow();
  });
  it('rejects undeclared props, disabled components and unsafe context paths', () => {
    const d = original(),
      i = newComponentInstance('a', d.id);
    i.props['Unknown'] = 'x';
    expect(() => resolveComponentInstance(d, i)).toThrow(/no longer declared/);
    delete i.props['Unknown'];
    expect(() => resolveComponentInstance({ ...d, disabled: true }, i)).toThrow(/disabled/);
    expect(() => resolveComponentInstance(d, { ...i, definition: 'wrong' })).toThrow(/identity/);
    expect(() =>
      parseComponentFile(JSON.stringify({ ...i, context: '../Outside.mindpage.json' })),
    ).toThrow();
  });
  it('preserves native instance references and typed move rewrites without rewriting JSX', () => {
    const d = newDocument();
    d.blocks = [
      { id: 'widget', type: 'component', instancePath: 'Widgets/A.component-instance.json' },
    ];
    expect(parseDocument(serializeDocument(d)).blocks[0]!.instancePath).toBe(
      'Widgets/A.component-instance.json',
    );
    const moved = JSON.parse(
      rewriteConnectedReferences('Page.mindpage.json', serializeDocument(d), 'Widgets', 'Moved'),
    );
    expect(moved.blocks[0].instancePath).toBe('Moved/A.component-instance.json');
    const i = { ...newComponentInstance('i', 'metric'), context: 'Pages/A.mindpage.json' };
    expect(
      JSON.parse(
        rewriteConnectedReferences('I.component-instance.json', JSON.stringify(i), 'Pages', 'New'),
      ).context,
    ).toBe('New/A.mindpage.json');
  });
  it('renders Markdown mounts and keeps fenced references as source', () => {
    const path = 'Widgets/A.component-instance.json';
    expect(renderMarkdown(`![[${path}]]`, { files: [path] })).toContain(
      'data-ms-component="' + path + '"',
    );
    expect(renderMarkdown('```\n![[' + path + ']]\n```', { files: [path] })).not.toContain(
      'data-ms-component=',
    );
  });
});
