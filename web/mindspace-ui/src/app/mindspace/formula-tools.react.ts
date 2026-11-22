import * as React from 'react';
import {
  inspectDocumentDependencies,
  formulaCompletions,
  previewFormula,
  requestColumnFocus,
  type DependencyNode,
} from './lib/formula-diagnostics';
import { evaluateDocument } from './lib/connected-document';
import { databaseEvaluator } from './lib/database';
import { formatFormula, type FormulaValue } from './lib/formula';
import type { DocumentSurfaceProps } from './connected-document.react';
const h = React.createElement;
export function FormulaEditor({
  label,
  value,
  onChange,
  props,
  rowBinding,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  props: DocumentSurfaceProps;
  rowBinding?: string;
}) {
  const input = React.useRef<HTMLTextAreaElement>(null),
    [cursor, setCursor] = React.useState(value.length),
    [assist, setAssist] = React.useState(false),
    [active, setActive] = React.useState(0);
  const values: Record<string, FormulaValue> = {
    ...props.context,
    ...Object.fromEntries(
      evaluateDocument(props.document, props.context)
        .filter((v) => !v.error)
        .map((v) => [v.name, v.value ?? null]),
    ),
  };
  const path = props.document.bindings[rowBinding ?? 'parent'],
    db = props.databases[path ?? ''],
    row = db?.rows[0];
  if (db && row) {
    const evalCell = databaseEvaluator((p) => props.databases[p] ?? null);
    for (const p of db.properties) {
      values['Row.' + p.id] = evalCell(path!, db, row, p.id).value;
      values['Row.' + p.name] = values['Row.' + p.id]!;
    }
    values['Row.id'] = row.id;
  }
  const preview = previewFormula(value, values),
    before = value.slice(0, cursor),
    match = /prop\("([^"\n]*)$/.exec(before),
    word = /[A-Za-z_][A-Za-z_0-9]*$/.exec(before),
    catalog = formulaCompletions(props.document, props.databases);
  if (db)
    for (const p of db.properties)
      for (const key of ['Row.' + p.id, 'Row.' + p.name])
        catalog.push({ label: key, insert: 'prop(' + JSON.stringify(key) + ')', kind: 'property' });
  const query = match?.[1] ?? word?.[0] ?? '',
    options = catalog
      .filter((o) =>
        match
          ? o.kind === 'property' && o.label.toLowerCase().includes(query.toLowerCase())
          : o.label.toLowerCase().startsWith(query.toLowerCase()),
      )
      .slice(0, 12);
  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    const from = match ? cursor - match[0].length : cursor - (word?.[0].length ?? 0),
      tail = value.slice(cursor),
      trim = match && tail.startsWith('")') ? 2 : match && tail.startsWith('"') ? 1 : 0,
      next = value.slice(0, from) + option.insert + tail.slice(trim);
    onChange(next);
    setAssist(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(from + option.insert.length, from + option.insert.length);
      setCursor(from + option.insert.length);
    });
  };
  return h(
    'div',
    { className: 'formula-editor' },
    h(
      'label',
      null,
      label,
      h('textarea', {
        ref: input,
        'aria-label': label,
        value,
        spellCheck: false,
        rows: 3,
        onSelect: (e: React.SyntheticEvent<HTMLTextAreaElement>) =>
          setCursor(e.currentTarget.selectionStart),
        onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
          onChange(e.target.value);
          setCursor(e.target.selectionStart);
          setActive(0);
          setAssist(true);
        },
        onKeyDown: (e: React.KeyboardEvent) => {
          if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
            e.preventDefault();
            setAssist(true);
            return;
          }
          if (!assist || !options.length) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            setAssist(false);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive(
              (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length,
            );
          } else if (e.key === 'Tab') {
            e.preventDefault();
            choose(active);
          }
        },
      }),
    ),
    h(
      'button',
      {
        type: 'button',
        onClick: () => {
          setAssist(!assist);
          setActive(0);
        },
      },
      assist ? 'Hide suggestions' : 'Formula suggestions',
    ),
    assist &&
      h(
        'div',
        { role: 'listbox', 'aria-label': 'Formula suggestions', className: 'formula-completions' },
        options.map((option, index) =>
          h(
            'button',
            {
              key: option.kind + option.label + index,
              type: 'button',
              role: 'option',
              'aria-selected': active === index,
              onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
              onClick: () => choose(index),
            },
            option.label,
          ),
        ),
      ),
    value &&
      h(
        'div',
        { className: 'formula-preview', role: 'status' },
        preview.error
          ? '⚠ ' +
              preview.error +
              (preview.inspection.position !== undefined
                ? ' (character ' + (preview.inspection.position + 1) + ')'
                : '')
          : preview.type + ': ' + formatFormula(preview.value ?? null),
        rowBinding && ' · preview uses the first source record',
      ),
    preview.inspection.unknownFunctions.length > 0 &&
      h(
        'small',
        { role: 'alert' },
        'Unknown function: ' + preview.inspection.unknownFunctions.join(', '),
      ),
    h(
      'small',
      null,
      'Dependencies: ' +
        (preview.inspection.dependencies.map((d) => d.name).join(', ') || 'none') +
        (preview.inspection.dynamicDependencies ? ' · dynamic references need runtime values' : ''),
    ),
  );
}
export function FormulaInspector({ props }: { props: DocumentSurfaceProps }) {
  const [open, setOpen] = React.useState(false),
    [search, setSearch] = React.useState(''),
    [selected, setSelected] = React.useState('');
  const analysis = React.useMemo(() => {
    if (!open) return null;
    try {
      return { report: inspectDocumentDependencies(props.document, props.databases) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [open, props.document, props.databases]);
  const report = analysis?.report,
    nodes = report?.nodes ?? [],
    lookup = new Map(nodes.map((n) => [n.id, n])),
    visible = nodes.filter(
      (n) =>
        (n.expression !== undefined || n.kind === 'rollup' || n.kind === 'component') &&
        (!search ||
          (n.label + ' ' + (n.expression ?? '') + ' ' + n.issues.join(' ') + ' ' + (n.explanation ?? ''))
            .toLowerCase()
            .includes(search.toLowerCase())),
    ),
    current = lookup.get(selected) || visible[0];
  const navigate = (node: DependencyNode) => {
    if (node.column && node.path) {
      const header = document.querySelector<HTMLElement>(
        'app-database-view[data-database-path="' +
          CSS.escape(node.path) +
          '"] th[data-column="' +
          CSS.escape(node.column) +
          '"]',
      );
      if (header) {
        header.tabIndex = -1;
        header.scrollIntoView({ block: 'center', inline: 'center' });
        header.focus();
        return;
      }
      requestColumnFocus(node.path, node.column);
      props.open(node.path);
      return;
    }
    if (node.block) {
      const block = document.querySelector<HTMLElement>(
        '[data-block-id="' + CSS.escape(node.block) + '"]',
      );
      block?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (block) {
        block.setAttribute('tabindex', '-1');
        block.focus();
      }
    } else if (node.path) props.open(node.path);
  };
  return h(
    'div',
    { className: 'formula-inspector' },
    h(
      'button',
      { type: 'button', 'aria-expanded': open, onClick: () => setOpen(!open) },
      'Formula dependencies',
    ),
    open &&
      h(
        'section',
        { role: 'region', 'aria-label': 'Formula dependency inspector' },
        h(
          'header',
          null,
          h('h2', null, 'Formula dependencies'),
          h(
            'button',
            {
              type: 'button',
              'aria-label': 'Close formula inspector',
              onClick: () => setOpen(false),
            },
            'Close',
          ),
        ),
        analysis?.error && h('p', { role: 'alert' }, analysis.error),
        report &&
          h(
            React.Fragment,
            null,
            h(
              'p',
              null,
              report.nodes.length +
                ' nodes · ' +
                report.cycles.length +
                ' cycles' +
                (report.clock.used ? ' · refreshes every UTC minute' : ''),
            ),
            h('input', {
              type: 'search',
              'aria-label': 'Search dependencies',
              value: search,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value),
              placeholder: 'Property, expression or error',
            }),
            h(
              'div',
              { className: 'dependency-layout' },
              h(
                'nav',
                { 'aria-label': 'Formula nodes' },
                visible.slice(0, 200).map((node) =>
                  h(
                    'button',
                    {
                      key: node.id,
                      type: 'button',
                      'aria-pressed': node.id === current?.id,
                      onClick: () => setSelected(node.id),
                    },
                    node.issues.length || node.valueError ? '⚠ ' : '',
                    node.label,
                  ),
                ),
                visible.length > 200 &&
                  h('p', null, 'Refine search to inspect more than 200 results.'),
              ),
              current &&
                h(
                  'article',
                  null,
                  h('h3', null, current.label),
                  h(
                    'code',
                    null,
                    current.expression ?? (current.kind === 'rollup' ? 'Rollup' : 'Stored value'),
                  ),
                  h(
                    'p',
                    { role: 'status' },
                    current.valueError ||
                      (current.valueType ?? 'unknown') +
                        ': ' +
                        formatFormula(current.value ?? null),
                  ),
                  current.explanation && h('p', null, current.explanation),
                  current.active === false && h('p', null, 'This version is not used by a block.'),
                  current.issues.map((issue, i) => h('p', { key: i, role: 'alert' }, issue)),
                  current.block || current.path
                    ? h(
                        'button',
                        { type: 'button', onClick: () => navigate(current) },
                        'Open source',
                      )
                    : null,
                  h('h4', null, 'References'),
                  current.references.map((ref, i) =>
                    h(
                      'div',
                      { key: ref.name + i },
                      h('code', null, ref.name),
                      ref.classification && h('span', null, ' ' + ref.classification.replaceAll('-', ' ')),
                      ref.id && lookup.has(ref.id)
                        ? h(
                            'button',
                            { type: 'button', onClick: () => setSelected(ref.id!) },
                            'Inspect ' + lookup.get(ref.id)!.label,
                          )
                        : h('span', null, ' — missing'),
                    ),
                  ),
                  current.dependencies
                    .filter((id) => !current.references.some((r) => r.id === id))
                    .map((id) =>
                      h(
                        'button',
                        { key: id, type: 'button', onClick: () => setSelected(id) },
                        lookup.get(id)?.label ?? id,
                      ),
                    ),
                  h('h4', null, 'Used by'),
                  nodes
                    .filter((n) => n.dependencies.includes(current.id))
                    .slice(0, 100)
                    .map((node) =>
                      h(
                        'button',
                        { key: node.id, type: 'button', onClick: () => setSelected(node.id) },
                        node.label,
                      ),
                    ),
                ),
            ),
            report.cycles.length > 0 &&
              h(
                'details',
                null,
                h('summary', null, 'Cycle paths'),
                report.cycles.map((cycle, i) =>
                  h('p', { key: i }, cycle.map((id) => lookup.get(id)?.label ?? id).join(' → ')),
                ),
              ),
          ),
      ),
  );
}
