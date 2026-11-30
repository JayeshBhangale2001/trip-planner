import { describe, it, expect } from 'vitest';
import { appStructureIndex, editAppStructure, type AppStructureEdit } from './app-structure';
import {
  compositionStarter,
  appQueries,
  createAppResolver,
  type AppComposition,
  type AppNode,
} from './app-composition';
import { expenseStarter } from './app-records';
import { promoteAppDefinition } from './app-definition-authoring';
function fixture(expenses = false) {
  const s = expenses ? expenseStarter() : compositionStarter();
  return {
    app: s.app,
    source: JSON.stringify(s.app),
    files: Object.fromEntries(s.files.map((f) => [f.path, f.text])),
  };
}
function apply(edit: AppStructureEdit, s = fixture()) {
  return editAppStructure(s.source, s.files, edit);
}
function lookup(app: AppComposition, files: Record<string, string>, id: string) {
  return appStructureIndex(app, files).find((e) => e.node.id === id)!;
}
const text: AppNode = { id: 'new-text', component: 'ui.text', props: { text: 'Hello' } };
describe('visual app structure editing', () => {
  it('indexes stable identities, parents, depth, native slots and descendants across screens', () => {
    const s = fixture(),
      index = appStructureIndex(s.app, s.files),
      root = index[0];
    expect(root.parent).toBeUndefined();
    expect(root.descendants).toBeGreaterThan(2);
    expect(lookup(s.app, s.files, 'count')).toMatchObject({
      parent: 'metrics',
      slot: 'content',
      index: 0,
      depth: 2,
      type: 'ui.metric',
      slots: [],
    });
    expect(index.some((e) => e.screen === 'records')).toBe(true);
  });
  it('inserts at a chosen position with no source, database, variant or sibling mutation', () => {
    const s = fixture(),
      before = JSON.stringify(s),
      next = apply(
        { kind: 'insert', parent: 'overview-root', slot: 'content', index: 1, node: text },
        s,
      );
    expect(next.screens[0].root.slots!.content[1]).toEqual(text);
    expect(JSON.stringify(s)).toBe(before);
    expect(next.variants).toEqual(s.app.variants);
    expect(next.actions).toEqual(s.app.actions);
  });
  it('appends and supports nested native subtrees', () => {
    const s = fixture(),
      next = apply(
        {
          kind: 'insert',
          parent: 'overview-root',
          slot: 'content',
          node: { id: 'new-card', component: 'ui.card', slots: { content: [text] } },
        },
        s,
      );
    expect(lookup(next, s.files, 'new-text')).toMatchObject({ parent: 'new-card', depth: 2 });
  });
  it('moves within one slot using the post-removal index', () => {
    const s = fixture(),
      next = apply(
        { kind: 'move', node: 'count', parent: 'metrics', slot: 'content', index: 1 },
        s,
      );
    expect(lookup(next, s.files, 'count').index).toBe(1);
    expect(lookup(next, s.files, 'total').index).toBe(0);
    expect(lookup(next, s.files, 'count').node).toEqual(lookup(s.app, s.files, 'count').node);
  });
  it('moves complete subtrees across screens, preserving local props, bindings and slots', () => {
    const s = fixture(),
      original = lookup(s.app, s.files, 'metrics').node;
    const next = apply(
      { kind: 'move', node: 'metrics', parent: 'records-root', slot: 'content' },
      s,
    );
    expect(lookup(next, s.files, 'metrics').node).toEqual(original);
    expect(lookup(next, s.files, 'count').screen).toBe('records');
    expect(lookup(next, s.files, 'total').parent).toBe('metrics');
  });
  it('removes a subtree without touching actions/queries or other screens', () => {
    const s = fixture(),
      next = apply({ kind: 'remove', node: 'metrics' }, s);
    expect(appStructureIndex(next, s.files).some((e) => e.node.id === 'count')).toBe(false);
    expect(next.screens[1]).toEqual(s.app.screens[1]);
    expect(next.queries).toEqual(s.app.queries);
  });
  it.each(['remove', 'move'] as const)('protects screen roots from %s', (kind) => {
    expect(() =>
      apply(
        kind === 'remove'
          ? { kind, node: 'overview-root' }
          : { kind, node: 'overview-root', parent: 'records-root', slot: 'content' },
      ),
    ).toThrow('Screen roots');
  });
  it('rejects self and descendant moves', () => {
    expect(() =>
      apply({ kind: 'move', node: 'metrics', parent: 'metrics', slot: 'content' }),
    ).toThrow('subtree');
    expect(() =>
      apply({ kind: 'move', node: 'overview-root', parent: 'metrics', slot: 'content' }),
    ).toThrow('subtree');
  });
  it.each([-1, 999, 0.5, NaN])('rejects invalid destination position %s', (index) => {
    expect(() =>
      apply({ kind: 'insert', parent: 'overview-root', slot: 'content', node: text, index }),
    ).toThrow('Position');
  });
  it('rejects duplicate identities and invalid native slots/references without partial source changes', () => {
    expect(() =>
      apply({
        kind: 'insert',
        parent: 'overview-root',
        slot: 'content',
        node: { ...text, id: 'count' },
      }),
    ).toThrow('duplicate');
    expect(() => apply({ kind: 'insert', parent: 'count', slot: 'content', node: text })).toThrow(
      'slot',
    );
    expect(() =>
      apply({ kind: 'insert', parent: 'overview-root', slot: '__proto__', node: text }),
    ).toThrow('slot');
    expect(() => apply({ kind: 'remove', node: 'missing' })).toThrow('unavailable');
    expect(() =>
      apply({
        kind: 'insert',
        parent: 'overview-root',
        slot: 'content',
        node: { id: 'bad', component: 'ui.record-form', props: { action: 'missing' } },
      }),
    ).toThrow();
  });
  it('refuses removal of a referenced native form', () => {
    const s = fixture(true);
    expect(() => apply({ kind: 'remove', node: 'entry-form' }, s)).toThrow();
  });
  it('inserts native forms wired to existing save actions', () => {
    const s = fixture(true),
      next = apply(
        {
          kind: 'insert',
          parent: s.app.screens[0].root.id,
          slot: 'content',
          node: { id: 'second-form', component: 'ui.record-form', props: { action: 'save' } },
        },
        s,
      );
    expect(lookup(next, s.files, 'second-form').type).toBe('ui.record-form');
  });
  it('supports reusable presets and inherited native container slots', () => {
    const s = fixture(),
      p = promoteAppDefinition(
        s.source,
        s.files,
        1,
        'metrics',
        'Components/Grid.app-component.json',
        'grid',
        'Grid',
      );
    const files = { ...s.files, [p.operations[0].path]: p.operations[0].text },
      source = p.operations[1].text;
    const next = editAppStructure(source, files, {
      kind: 'insert',
      parent: 'metrics',
      slot: 'content',
      node: { ...text, component: 'ui.text' },
    });
    expect(lookup(next, files, 'metrics').node.component).toBe('preset:grid');
    expect(lookup(next, files, 'new-text').parent).toBe('metrics');
  });
  it('applies independent desktop/phone columns while preserving inherited defaults and siblings', () => {
    const s = fixture(),
      next = apply({ kind: 'layout', node: 'metrics', columns: 4, mobileColumns: 2 }, s);
    const n = lookup(next, s.files, 'metrics').node,
      resolve = createAppResolver(next, s.files, next.state, appQueries(next, s.files, next.state));
    expect(resolve(n).props).toMatchObject({ columns: 4, mobileColumns: 2 });
    expect(lookup(s.app, s.files, 'metrics').node.props ?? {}).not.toHaveProperty('mobileColumns');
    expect(next.variants).toEqual(s.app.variants);
  });
  it.each([
    { columns: 0 },
    { columns: 5 },
    { mobileColumns: 0 },
    { mobileColumns: 3 },
    { mobileColumns: 1.5 },
  ])('validates responsive bounds %o', (change) => {
    expect(() => apply({ kind: 'layout', node: 'metrics', ...change })).toThrow('columns');
  });
  it('edits root stack spacing, but refuses irrelevant layout props or bound overrides', () => {
    const s = fixture(),
      next = apply({ kind: 'layout', node: 'overview-root', gap: 24 }, s);
    expect(next.screens[0].root.props!.gap).toBe(24);
    expect(() => apply({ kind: 'layout', node: 'count', gap: 4 })).toThrow('Choose grid');
    expect(() => apply({ kind: 'layout', node: 'overview-root', columns: 2 })).toThrow(
      'Choose grid',
    );
    expect(() => apply({ kind: 'layout', node: 'overview-root' })).toThrow('Choose grid');
    s.app.state.cols = 2;
    lookup(s.app, s.files, 'metrics').node.bindings = { columns: { state: 'cols' } };
    s.source = JSON.stringify(s.app);
    expect(() => apply({ kind: 'layout', node: 'metrics', columns: 3 }, s)).toThrow('binding');
  });
  it('rejects non-numeric layout values instead of silently clearing an override', () => {
    expect(() => apply({ kind: 'layout', node: 'metrics', columns: undefined })).toThrow(
      'finite numbers',
    );
    expect(() => apply({ kind: 'layout', node: 'overview-root', gap: Infinity })).toThrow(
      'finite numbers',
    );
  });
  it('rejects malformed/unknown edit kinds and composition depth limits', () => {
    expect(() => apply(null as any)).toThrow('structure');
    expect(() => apply({ kind: 'execute' } as any)).toThrow('Unknown');
    let subtree: AppNode = text;
    for (let i = 0; i < 17; i++)
      subtree = { id: 'nested-' + i, component: 'ui.stack', slots: { content: [subtree] } };
    expect(() =>
      apply({ kind: 'insert', parent: 'overview-root', slot: 'content', node: subtree }),
    ).toThrow('depth');
  });
});
