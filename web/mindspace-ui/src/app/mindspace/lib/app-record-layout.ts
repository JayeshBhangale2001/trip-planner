/** Declarative native field slots. Layouts never change record actions or stored schemas. */
import { DATE_FORMATS, TIME_FORMATS, isValidTimeZone } from './database';
export interface RecordSlot {
  property: string;
  label?: string;
  help?: string;
  span?: number;
  /** Per-slot display override only; never changes the stored value or property format. */
  dateFormat?: string;
  includeTime?: boolean;
  timeFormat?: 'hidden' | 'h:mm A' | 'H:mm';
  timeZone?: string;
}
export interface RecordSection {
  id: string;
  title?: string;
  description?: string;
  fields: RecordSlot[];
}
export interface RecordLayout {
  columns: number;
  sections: RecordSection[];
}
export const RECORD_LAYOUT_CONTRACT = {
  columns: [1, 2, 3],
  maxSections: 10,
  maxFields: 30,
  section: {
    id: 'stable-id',
    title: 'optional text (100 chars)',
    description: 'optional text (500 chars)',
    fields: [
      {
        property: 'native-property-id',
        label: 'optional label (100 chars)',
        help: 'optional help (500 chars)',
        span: '1..columns (default 1)',
        dateFormat: 'optional relative date style for this slot only',
        includeTime: 'optional boolean; append the stored time for this slot only',
        timeFormat: 'optional hidden | h:mm A | H:mm for this slot only',
        timeZone: 'optional IANA zone for this slot only',
      },
    ],
  },
  form: 'Every action field exactly once; layout does not change validation or writes.',
  views: 'Explicit property subset/order; table sections become grouped column headers.',
  responsive: 'Field columns and spans collapse to one below 768px; tables scroll.',
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const identity = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v) &&
  !['__proto__', 'prototype', 'constructor'].includes(v);
const keys = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).every((k) => allowed.includes(k));
const optionalText = (v: unknown, max: number) =>
  v === undefined || (typeof v === 'string' && v.length <= max);
export function parseRecordLayout(value: unknown): RecordLayout {
  if (
    !object(value) ||
    !keys(value, ['columns', 'sections']) ||
    ![1, 2, 3].includes(Number(value['columns'])) ||
    typeof value['columns'] !== 'number' ||
    !Array.isArray(value['sections']) ||
    !value['sections'].length ||
    value['sections'].length > 10
  )
    throw Error('Record layout needs 1–3 columns and 1–10 sections.');
  const sections = new Set<string>(),
    fields = new Set<string>();
  for (const section of value['sections']) {
    if (
      !object(section) ||
      !keys(section, ['id', 'title', 'description', 'fields']) ||
      !identity(section['id']) ||
      sections.has(section['id']) ||
      !optionalText(section['title'], 100) ||
      !optionalText(section['description'], 500) ||
      !Array.isArray(section['fields']) ||
      !section['fields'].length ||
      section['fields'].length > 30
    )
      throw Error('Invalid or duplicate record layout section.');
    sections.add(section['id']);
    for (const field of section['fields']) {
      if (
        !object(field) ||
        !keys(field, [
          'property',
          'label',
          'help',
          'span',
          'dateFormat',
          'includeTime',
          'timeFormat',
          'timeZone',
        ]) ||
        !identity(field['property']) ||
        fields.has(field['property']) ||
        !optionalText(field['label'], 100) ||
        (field['label'] !== undefined && !(field['label'] as string).trim()) ||
        !optionalText(field['help'], 500) ||
        (field['span'] !== undefined &&
          (!Number.isInteger(field['span']) ||
            Number(field['span']) < 1 ||
            Number(field['span']) > Number(value['columns']))) ||
        (field['dateFormat'] !== undefined &&
          (typeof field['dateFormat'] !== 'string' || !DATE_FORMATS.includes(field['dateFormat']))) ||
        (field['includeTime'] !== undefined && typeof field['includeTime'] !== 'boolean') ||
        (field['timeFormat'] !== undefined &&
          !TIME_FORMATS.includes(field['timeFormat'] as 'hidden' | 'h:mm A' | 'H:mm')) ||
        (field['timeZone'] !== undefined &&
          (typeof field['timeZone'] !== 'string' || !isValidTimeZone(field['timeZone'])))
      )
        throw Error('Invalid or duplicate record field slot.');
      fields.add(field['property']);
      if (fields.size > 30) throw Error('Record layouts support up to 30 field slots.');
    }
  }
  return value as unknown as RecordLayout;
}
export function recordSlots(layout: RecordLayout): RecordSlot[] {
  return layout.sections.flatMap((s) => s.fields);
}
export function validateRecordLayout(
  layout: RecordLayout,
  properties: readonly string[],
  actionFields?: readonly string[],
): void {
  const slots = recordSlots(layout).map((f) => f.property);
  if (slots.some((id) => !properties.includes(id)))
    throw Error('Record layout references an unavailable native property.');
  if (
    actionFields &&
    (slots.length !== actionFields.length ||
      actionFields.some((id) => !slots.includes(id)) ||
      slots.some((id) => !actionFields.includes(id)))
  )
    throw Error('Form layout must include every declared action field exactly once.');
}
