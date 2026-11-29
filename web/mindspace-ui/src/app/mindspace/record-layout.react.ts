import { createElement as h, type ReactNode, type CSSProperties } from 'react';
import type { RecordLayout, RecordSlot } from './lib/app-record-layout';
/** Reusable field-slot renderer: only its caller owns native editors and command capabilities. */
export function RecordSections(p: {
  layout: RecordLayout;
  form?: boolean;
  render: (slot: RecordSlot) => ReactNode;
}) {
  return h(
    'div',
    { className: 'record-sections' },
    ...p.layout.sections.map((section) =>
      h(
        p.form ? 'fieldset' : 'section',
        { key: section.id, className: 'record-section', 'aria-label': section.title || section.id },
        section.title && h(p.form ? 'legend' : 'h3', null, section.title),
        section.description && h('p', { className: 'quiet' }, section.description),
        h(
          'div',
          {
            className: 'record-slot-grid',
            style: { '--record-columns': p.layout.columns } as CSSProperties,
          },
          ...section.fields.map((slot) =>
            h(
              'div',
              {
                key: slot.property,
                className: 'record-field-slot',
                'data-record-field': slot.property,
                style: { '--field-span': slot.span ?? 1 } as CSSProperties,
              },
              p.render(slot),
              slot.help && h('small', { className: 'quiet' }, slot.help),
            ),
          ),
        ),
      ),
    ),
  );
}
export const recordLayoutStyles = `.composition-app .record-sections{display:grid;gap:20px;grid-column:1/-1;min-width:0}.composition-app .record-section{border:0;margin:0;padding:0;min-width:0}.composition-app .record-section>legend,.composition-app .record-section>h3{font-weight:650;font-size:18px;margin-bottom:8px}.composition-app .record-section>p{margin-bottom:12px}.composition-app .record-slot-grid{display:grid;grid-template-columns:repeat(var(--record-columns),minmax(0,1fr));gap:16px}.composition-app .record-field-slot{display:grid;align-content:start;gap:6px;grid-column:span var(--field-span);min-width:0}.composition-app .record-field-slot dl{margin:0}.composition-app .record-field-slot dd{margin-top:4px}.composition-app .record-field-slot small{overflow-wrap:anywhere}.composition-app .record-field-slot>.rich-field{grid-column:auto!important}.composition-app th small{display:block;font-weight:400}@media(max-width:767px){.composition-app .record-slot-grid{grid-template-columns:1fr}.composition-app .record-field-slot{grid-column:1}}`;
