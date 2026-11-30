import * as React from 'react';
import {
  APP_COMPONENTS,
  appQueries,
  createAppResolver,
  type AppComposition,
  type AppNode,
  type AppValue,
} from './lib/app-composition';
import { appStructureIndex, type AppStructureEdit } from './lib/app-structure';
import { inspectAppDefinitions } from './lib/app-definition';
const h = React.createElement;
function freshId(app: AppComposition, component: string, reserved = '') {
  const ids = new Set<string>();
  const walk = (n: AppNode) => {
    ids.add(n.id);
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
  const stem = component
    .replace(/^ui\./, '')
    .replace(/[^A-Za-z0-9_.-]/g, '-')
    .slice(0, 80);
  let i = 1;
  while (ids.has(stem + '-' + i) || reserved === stem + '-' + i) i++;
  return stem + '-' + i;
}
export function AppStructureAuthoring(p: {
  app: AppComposition;
  files: Record<string, string>;
  screen: string;
  selected: string;
  locked: boolean;
  choose: (id: string) => void;
  edit: (edit: AppStructureEdit, selected: string) => void;
}) {
  const [component, setComponent] = React.useState('ui.text'),
    [id, setId] = React.useState(() => freshId(p.app, 'ui.text')),
    [props, setProps] = React.useState<Record<string, AppValue>>({ text: 'New text' }),
    [destination, setDestination] = React.useState(''),
    [position, setPosition] = React.useState(''),
    [confirm, setConfirm] = React.useState(false),
    [bindingProperty, setBindingProperty] = React.useState(''),
    [bindingField, setBindingField] = React.useState(''),
    [error, setError] = React.useState(''),
    [columns, setColumns] = React.useState(2),
    [mobileColumns, setMobileColumns] = React.useState(1),
    [gap, setGap] = React.useState(16);
  let entries: ReturnType<typeof appStructureIndex> = [],
    inspectionError = '';
  try {
    entries = appStructureIndex(p.app, p.files);
  } catch (e) {
    inspectionError = (e as Error).message;
  }
  const selected = entries.find((e) => e.node.id === p.selected),
    targets = entries.flatMap((e) =>
      e.slots.map((slot) => ({ entry: e, slot, value: e.node.id + '/' + slot })),
    );
  const resolver = createAppResolver(
    p.app,
    p.files,
    p.app.state,
    (() => {
      try {
        return appQueries(p.app, p.files, p.app.state);
      } catch {
        return {};
      }
    })(),
  );
  React.useEffect(() => {
    const own = targets.find((t) => t.entry.node.id === p.selected),
      parent = targets.find(
        (t) => t.entry.node.id === selected?.parent && t.slot === selected?.slot,
      );
    setDestination(
      (own ?? parent ?? targets.find((t) => t.entry.screen === p.screen) ?? targets[0])?.value ??
        '',
    );
    setConfirm(false);
    const property = APP_COMPONENTS[selected?.type ?? '']?.rowBindings?.[0] ?? '';
    setBindingProperty(property);
    const binding = selected?.node.bindings?.[property];
    setBindingField(binding && 'row' in binding ? binding.row : '');
    setPosition('');
    setError('');
    if (selected) {
      const values = resolver(
        selected.node,
        false,
        selected.rowQuery ? { query: selected.rowQuery } : undefined,
      ).props;
      setColumns(Number(values['columns'] ?? 2));
      setMobileColumns(Number(values['mobileColumns'] ?? 1));
      setGap(Number(values['gap'] ?? 16));
    }
  }, [p.selected, p.app, p.screen]);
  const run = (edit: AppStructureEdit, next = p.selected) => {
    try {
      p.edit(edit, next);
      setConfirm(false);
      setError('');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const unique = (component: string, reserved = '') => freshId(p.app, component, reserved);
  const target = targets.find((t) => t.value === destination);
  const rowQuery =
    target?.entry.type === 'ui.records' && target.slot === 'row'
      ? String(resolver(target.entry.node).props['query'])
      : target?.entry.rowQuery;
  const options = [
    ...Object.entries(APP_COMPONENTS).map(([value, c]) => ({ value, label: c.label })),
    ...Object.keys(p.app.variants).map((value) => ({ value, label: 'Variant: ' + value })),
    ...Object.values(inspectAppDefinitions(p.files).definitions)
      .filter((e) => !e.definition.disabled)
      .map((e) => ({
        value: 'preset:' + e.definition.id,
        label: 'Reusable: ' + e.definition.name,
      })),
  ].filter((o) => {
    try {
      const type = resolver({ id: 'structure-candidate', component: o.value }, true).type;
      return (
        type.startsWith('ui.') &&
        (rowQuery ? APP_COMPONENTS[type]?.rowSafe : type !== 'ui.record-value')
      );
    } catch {
      return (
        Object.hasOwn(APP_COMPONENTS, o.value) &&
        (rowQuery ? APP_COMPONENTS[o.value].rowSafe : o.value !== 'ui.record-value')
      );
    }
  });
  let type = component,
    values: Record<string, AppValue> = props;
  try {
    const r = resolver({ id: 'structure-candidate', component, props }, true);
    type = r.type;
    values = r.props;
  } catch {
    values = {
      ...Object.fromEntries(
        Object.entries(APP_COMPONENTS[type]?.props ?? {}).map(([key, s]) => [key, s.default]),
      ),
      ...props,
    };
  }
  const schema = APP_COMPONENTS[type]?.props ?? {};
  const specialOptions = (key: string): string[] | undefined => {
    if (key === 'property' && type === 'ui.record-value' && rowQuery)
      return appQueries(p.app, p.files, p.app.state)[rowQuery]?.properties.map((p) => p.id) ?? [];
    if (key === 'query') return Object.keys(p.app.queries);
    if (key === 'state')
      return Object.keys(p.app.state).filter((k) => typeof p.app.state[k] === 'string');
    if (key === 'action')
      return Object.entries(p.app.actions)
        .filter(([, a]) =>
          type === 'ui.record-form'
            ? a.kind === 'save-record'
            : !['save-record', 'delete-record'].includes(a.kind),
        )
        .map(([id]) => id);
    if (key === 'deleteAction')
      return Object.entries(p.app.actions)
        .filter(([, a]) => a.kind === 'delete-record')
        .map(([id]) => id);
    if (key === 'editForm')
      return entries.filter((e) => e.type === 'ui.record-form').map((e) => e.node.id);
    return undefined;
  };
  const disabled = p.locked || !!inspectionError;
  const insertionIndex = () => (position.trim() ? Number(position) : undefined);
  return h(
    'section',
    { 'aria-label': 'Structure and layout', className: 'structure-authoring' },
    h('h3', null, 'Structure and layout'),
    h(
      'p',
      null,
      'Arrange native components in preview, then publish the app. Database records stay unchanged.',
    ),
    h(
      'nav',
      { 'aria-label': 'Screen outline', className: 'structure-outline' },
      ...entries
        .filter((e) => e.screen === p.screen)
        .map((e) =>
          h(
            'button',
            {
              key: e.node.id,
              type: 'button',
              'aria-label': 'Select component ' + e.node.id,
              'aria-pressed': e.node.id === p.selected,
              disabled: p.locked,
              onClick: () => p.choose(e.node.id),
              style: { paddingInlineStart: 12 + Math.min(e.depth, 8) * 10 },
            },
            e.node.id + ' · ' + (APP_COMPONENTS[e.type]?.label ?? e.type),
          ),
        ),
    ),
    h(
      'label',
      null,
      'Destination slot',
      h(
        'select',
        {
          'aria-label': 'Destination slot',
          value: destination,
          disabled,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setDestination(e.target.value),
        },
        ...targets.map((t) =>
          h(
            'option',
            { key: t.value, value: t.value },
            t.entry.screen + ' / ' + t.entry.node.id + ' → ' + t.slot,
          ),
        ),
      ),
    ),
    h(
      'label',
      null,
      'Position (zero-based)',
      h('input', {
        'aria-label': 'Position (zero-based)',
        type: 'number',
        min: 0,
        value: position,
        placeholder: 'Blank appends',
        disabled,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setPosition(e.target.value),
      }),
    ),
    h(
      'details',
      null,
      h('summary', null, 'Insert a component'),
      h(
        'label',
        null,
        'New component type',
        h(
          'select',
          {
            'aria-label': 'New component type',
            value: component,
            disabled,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
              setComponent(e.target.value);
              setId(unique(e.target.value));
              setProps({});
              setError('');
            },
          },
          ...options.map((o) => h('option', { key: o.value, value: o.value }, o.label)),
        ),
      ),
      h(
        'label',
        null,
        'New component ID',
        h('input', {
          'aria-label': 'New component ID',
          value: id,
          disabled,
          maxLength: 100,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setId(e.target.value),
        }),
      ),
      ...Object.entries(schema).map(([key, s]) => {
        const label = 'New component ' + key,
          options = specialOptions(key);
        const change = (value: AppValue) => setProps((old) => ({ ...old, [key]: value }));
        return h(
          'label',
          { key },
          key,
          options
            ? h(
                'select',
                {
                  'aria-label': label,
                  value: String(values[key] ?? ''),
                  disabled,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => change(e.target.value),
                },
                h('option', { value: '' }, 'Choose / none'),
                ...options.map((value) => h('option', { key: value, value }, value)),
              )
            : h('input', {
                'aria-label': label,
                disabled,
                type:
                  s.type === 'checkbox'
                    ? 'checkbox'
                    : s.type === 'number' || (s.type === 'value' && typeof values[key] === 'number')
                      ? 'number'
                      : 'text',
                ...(s.type === 'checkbox'
                  ? { checked: !!values[key] }
                  : { value: values[key] ?? s.default }),
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  change(
                    s.type === 'checkbox'
                      ? e.target.checked
                      : e.target.type === 'number'
                        ? Number(e.target.value)
                        : e.target.value,
                  ),
              }),
        );
      }),
      h(
        'button',
        {
          disabled: disabled || !target,
          onClick: () => {
            if (!target) return;
            if (
              run(
                {
                  kind: 'insert',
                  parent: target.entry.node.id,
                  slot: target.slot,
                  index: insertionIndex(),
                  node: { id, component, props },
                },
                id,
              )
            ) {
              setId(unique(component, id));
              setProps({});
            }
          },
        },
        'Insert component',
      ),
    ),
    selected &&
      h(
        React.Fragment,
        null,
        selected.type === 'ui.records' &&
          !selected.node.slots?.['row']?.length &&
          h(
            'button',
            {
              disabled,
              onClick: () => {
                const query = String(resolver(selected.node).props['query']),
                  fields = appQueries(p.app, p.files, p.app.state)[query].properties.slice(0, 2),
                  cardId = unique('row-card');
                run(
                  {
                    kind: 'insert',
                    parent: selected.node.id,
                    slot: 'row',
                    node: {
                      id: cardId,
                      component: 'ui.card',
                      slots: {
                        content: fields.map((field, i) => ({
                          id: unique(cardId + '-field-' + i),
                          component: 'ui.record-value',
                          props: { property: field.id },
                        })),
                      },
                    },
                  },
                  cardId,
                );
              },
            },
            'Create row template',
          ),
        selected.rowQuery &&
          APP_COMPONENTS[selected.type]?.rowBindings?.length &&
          h(
            'fieldset',
            { disabled },
            h('legend', null, 'Row data binding'),
            h(
              'label',
              null,
              'Presentation property',
              h(
                'select',
                {
                  'aria-label': 'Row binding property',
                  value: bindingProperty,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                    setBindingProperty(e.target.value);
                    const b = selected.node.bindings?.[e.target.value];
                    setBindingField(b && 'row' in b ? b.row : '');
                  },
                },
                ...APP_COMPONENTS[selected.type].rowBindings!.map((key) =>
                  h('option', { key, value: key }, key),
                ),
              ),
            ),
            h(
              'label',
              null,
              'Row field',
              h(
                'select',
                {
                  'aria-label': 'Row binding field',
                  value: bindingField,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                    setBindingField(e.target.value),
                },
                h('option', { value: '' }, 'No row binding'),
                ...appQueries(p.app, p.files, p.app.state)
                  [selected.rowQuery].properties.filter(
                    (p) => !['relation', 'files', 'multi-select'].includes(p.type),
                  )
                  .map((field) => h('option', { key: field.id, value: field.id }, field.name)),
              ),
            ),
            h(
              'button',
              {
                onClick: () =>
                  run({
                    kind: 'bind-row',
                    node: selected.node.id,
                    property: bindingProperty,
                    field: bindingField,
                  }),
              },
              'Apply row binding',
            ),
          ),
        h(
          'p',
          null,
          selected.parent
            ? 'Selected: ' +
                selected.node.id +
                ' · ' +
                (selected.descendants + 1) +
                ' component(s) in subtree.'
            : 'Screen root: arrange its children or edit its layout.',
        ),
        selected.parent &&
          h(
            'div',
            { className: 'structure-actions' },
            h(
              'button',
              {
                disabled: disabled || selected.index === 0,
                onClick: () =>
                  run({
                    kind: 'move',
                    node: selected.node.id,
                    parent: selected.parent!,
                    slot: selected.slot!,
                    index: selected.index - 1,
                  }),
              },
              'Move earlier',
            ),
            h(
              'button',
              {
                disabled:
                  disabled ||
                  selected.index ===
                    (entries.find((e) => e.node.id === selected.parent)?.node.slots?.[
                      selected.slot!
                    ]?.length ?? 0) -
                      1,
                onClick: () =>
                  run({
                    kind: 'move',
                    node: selected.node.id,
                    parent: selected.parent!,
                    slot: selected.slot!,
                    index: selected.index + 1,
                  }),
              },
              'Move later',
            ),
            h(
              'button',
              {
                disabled: disabled || !target,
                onClick: () =>
                  target &&
                  run({
                    kind: 'move',
                    node: selected.node.id,
                    parent: target.entry.node.id,
                    slot: target.slot,
                    index: insertionIndex(),
                  }),
              },
              'Move to destination',
            ),
            h(
              'label',
              null,
              h('input', {
                type: 'checkbox',
                checked: confirm,
                disabled,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => setConfirm(e.target.checked),
              }),
              'Confirm subtree removal',
            ),
            h(
              'button',
              {
                disabled: disabled || !confirm,
                onClick: () => run({ kind: 'remove', node: selected.node.id }, selected.parent!),
              },
              'Remove component',
            ),
          ),
        ['ui.grid', 'ui.stack'].includes(selected.type) &&
          h(
            'fieldset',
            { disabled },
            h('legend', null, 'Container layout'),
            ...(selected.type === 'ui.grid'
              ? [
                  ['Desktop columns', columns, setColumns, 1, 4],
                  ['Phone columns', mobileColumns, setMobileColumns, 1, 2],
                ]
              : [['Stack spacing', gap, setGap, 0, 64]]
            ).map(([label, value, set, min, max]) =>
              h(
                'label',
                { key: String(label) },
                String(label),
                h('input', {
                  'aria-label': String(label),
                  type: 'number',
                  min: Number(min),
                  max: Number(max),
                  value: Number(value),
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                    (set as (v: number) => void)(Number(e.target.value)),
                }),
              ),
            ),
            h(
              'button',
              {
                onClick: () =>
                  run(
                    selected.type === 'ui.grid'
                      ? { kind: 'layout', node: selected.node.id, columns, mobileColumns }
                      : { kind: 'layout', node: selected.node.id, gap },
                  ),
              },
              'Apply layout settings',
            ),
          ),
      ),
    (error || inspectionError) &&
      h('p', { role: 'alert', className: 'component-error' }, error || inspectionError),
  );
}
export const structureAuthoringStyles =
  '.structure-authoring{border-block:1px solid var(--app-line);padding-block:16px;margin-block:16px;min-width:0}.structure-outline{display:grid!important;gap:4px!important;max-height:280px;overflow:auto}.structure-outline button{text-align:start;overflow-wrap:anywhere;min-width:0}.structure-outline button[aria-pressed=true]{background:var(--app-soft);border-color:var(--app-accent)}.structure-actions{display:flex;gap:8px;flex-wrap:wrap}.structure-actions label{display:flex!important;align-items:center;gap:8px}.structure-actions input[type=checkbox]{width:auto!important}.structure-authoring fieldset{min-width:0;margin-block:12px;padding:12px;border:1px solid var(--app-line);border-radius:12px}';
