import { describe, it, expect } from 'vitest';
import {
  newDocument,
  parseDocument,
  serializeDocument,
  validateControlValue,
  validateDocumentForm,
  controlOptions,
  documentBlockState,
  documentViewRows,
  runDocumentAction,
  type DocumentBlock,
} from './connected-document';
import { newDatabase, newRow, serializeDatabase } from './database';
function setup() {
  const d = newDocument('Trip'),
    db = newDatabase('Places');
  db.properties.push({ id: 'region', name: 'Region', type: 'text' });
  for (const region of ['North', 'South']) {
    const row = newRow(db);
    row.values[db.properties[0]!.id] = region + ' place';
    row.values['region'] = region;
    db.rows.push(row);
  }
  d.bindings = { places: 'Places.database.json' };
  const databases = { 'Places.database.json': db };
  return { d, db, databases };
}
const field = (
  control: DocumentBlock['control'],
  extra: Partial<DocumentBlock> = {},
): DocumentBlock => ({ id: 'field', type: 'control', property: 'Value', control, ...extra });
describe('advanced typed controls', () => {
  it('validates numeric bounds/steps and empty optional values without coercion', () => {
    const { d, databases } = setup(),
      b = field('number', { min: 1, max: 5, step: 0.5 });
    expect(validateControlValue(d, b, 2, databases)).toBeUndefined();
    for (const value of ['2', 0, 6, 2.2])
      expect(validateControlValue(d, b, value, databases)).toBeTruthy();
    expect(validateControlValue(d, b, null, databases)).toBeUndefined();
    expect(validateControlValue(d, { ...b, required: true }, null, databases)).toMatch(/required/);
  });
  it('validates real ISO dates, calendar bounds and checkbox values', () => {
    const { d, databases } = setup(),
      b = field('date', { minDate: '2026-01-01', maxDate: '2026-12-31' });
    expect(validateControlValue(d, b, '2026-02-28', databases)).toBeUndefined();
    expect(validateControlValue(d, b, '2026-02-31', databases)).toMatch(/valid date/);
    expect(validateControlValue(d, b, '2027-01-01', databases)).toMatch(/allowed dates/);
    expect(validateControlValue(d, field('checkbox'), 'true', databases)).toBeTruthy();
  });
  it('requires distinct, known multi-select values', () => {
    const { d, databases } = setup(),
      b = field('multi-select', { options: ['North', 'South'] });
    expect(validateControlValue(d, b, ['North'], databases)).toBeUndefined();
    for (const v of [['Other'], ['North', 'North'], 'North'])
      expect(validateControlValue(d, b, v, databases)).toBeTruthy();
  });
  it('record selectors keep stable IDs across label changes and diagnose deleted selections', () => {
    const { d, db, databases } = setup(),
      b = field('records', { binding: 'places' }),
      id = db.rows[0]!.id;
    expect(controlOptions(d, b, databases)[0]?.value).toBe(id);
    db.rows[0]!.values[db.properties[0]!.id] = 'Renamed';
    expect(controlOptions(d, b, databases)[0]?.label).toBe('Renamed');
    expect(validateControlValue(d, b, [id], databases)).toBeUndefined();
    db.rows.shift();
    expect(validateControlValue(d, b, [id], databases)).toMatch(/missing/);
  });
  it('evaluates custom validation over the field input and page properties', () => {
    const { d, databases } = setup();
    d.properties = { Limit: 10 };
    const b = field('number', {
      validate: 'prop("Input.Value") <= prop("Limit")',
      validationMessage: 'Too many days',
    });
    expect(validateControlValue(d, b, 8, databases)).toBeUndefined();
    expect(validateControlValue(d, b, 11, databases)).toBe('Too many days');
  });
  it('fails closed on bad conditions without mutating properties', () => {
    const { d } = setup(),
      before = serializeDocument(d);
    expect(documentBlockState(d, field('text', { visibleWhen: 'prop("Missing")' }))).toMatchObject({
      visible: false,
      disabled: true,
    });
    expect(serializeDocument(d)).toBe(before);
  });
  for (const invalid of [
    { required: 'yes' },
    { step: 0 },
    { min: 2, max: 1 },
    { control: 'javascript' },
    { minDate: '2026-02-31' },
  ])
    it('rejects invalid rule schema ' + JSON.stringify(invalid), () => {
      const d = newDocument();
      d.blocks = [field('text', invalid as never)];
      expect(() => parseDocument(serializeDocument(d))).toThrow();
    });
});
describe('conditional forms and atomic actions', () => {
  function form() {
    const a = setup();
    a.d.blocks = [
      {
        id: 'form',
        type: 'form',
        action: 'submit',
        children: [
          {
            id: 'include',
            type: 'control',
            property: 'Include',
            control: 'checkbox',
            required: false,
          },
          {
            id: 'amount',
            type: 'control',
            property: 'Amount',
            control: 'number',
            min: 1,
            max: 5,
            visibleWhen: 'prop("Input.Include")',
          },
          {
            id: 'optional',
            type: 'control',
            property: 'Optional',
            control: 'text',
            required: false,
            disabledWhen: 'true',
          },
        ],
      },
    ];
    a.d.actions = [
      {
        id: 'submit',
        label: 'Submit',
        form: 'form',
        operations: [
          { kind: 'set-property', property: 'Submitted', expression: 'prop("Input.Include")' },
        ],
      },
    ];
    return a;
  }
  it('keeps hidden/disabled values out of submissions while retaining caller drafts', () => {
    const { d, databases } = form(),
      input = { Include: false, Amount: 999, Optional: 'Do not submit' };
    const result = validateDocumentForm(d, 'form', input, databases);
    expect(result.errors).toEqual([]);
    expect(result.values).toEqual({ Include: false });
    expect(input.Amount).toBe(999);
  });
  it('defaults missing optional checkboxes to false and catches visible required fields', () => {
    const { d, databases } = form();
    expect(validateDocumentForm(d, 'form', {}, databases).values).toEqual({ Include: false });
    expect(
      validateDocumentForm(d, 'form', { Include: true }, databases).errors[0]?.message,
    ).toMatch(/required/);
  });
  it('enforces bound form rules even without a supplied form ID and never partially writes', () => {
    const { d, databases } = form(),
      source = serializeDocument(d);
    expect(() =>
      runDocumentAction(
        d,
        'submit',
        source,
        { Include: true, Amount: 20 },
        'key',
        '2026',
        databases,
      ),
    ).toThrow(/range/);
    expect(d.properties['Submitted']).toBeUndefined();
    const next = runDocumentAction(
      d,
      'submit',
      source,
      { Include: true, Amount: 3 },
      'key',
      '2026',
      databases,
    );
    expect(parseDocument(next).properties['Submitted']).toBe(true);
  });
  it('rejects duplicate field names and unmatched form actions', () => {
    const { d } = form();
    d.blocks[0]!.children!.push({
      id: 'duplicate',
      type: 'control',
      property: 'Include',
      control: 'text',
    });
    expect(() => parseDocument(serializeDocument(d))).toThrow(/unique/);
  });
  it('prevents hidden/disabled forms from executing and deleted forms from bypassing rules', () => {
    const { d, databases } = form();
    d.blocks[0]!.disabledWhen = 'true';
    expect(() =>
      runDocumentAction(d, 'submit', serializeDocument(d), {}, 'key', '2026', databases),
    ).toThrow(/disabled/);
    d.blocks = [];
    expect(() =>
      runDocumentAction(d, 'submit', serializeDocument(d), {}, 'key', '2026', databases),
    ).toThrow(/not found/);
  });
});
describe('connected view filters', () => {
  it('filters several views by the same page control, preserving source data and saved view rules', () => {
    const { d, db, databases } = setup();
    d.properties = { Regions: ['North'] };
    const before = serializeDatabase(db),
      filter = 'empty(prop("Regions")) or contains(prop("Regions"), prop("Row.region"))';
    for (const type of ['database', 'map', 'chart'] as const) {
      const b: DocumentBlock = { id: type, type, binding: 'places', filter };
      expect(documentViewRows(d, b, databases).rows.map((r) => r.values['region'])).toEqual([
        'North',
      ]);
      d.properties['Regions'] = ['South'];
      expect(documentViewRows(d, b, databases).rows.map((r) => r.values['region'])).toEqual([
        'South',
      ]);
      d.properties['Regions'] = ['North'];
    }
    expect(serializeDatabase(db)).toBe(before);
  });
  it('reports invalid expressions/missing fields with an empty result instead of unfiltered data', () => {
    const { d, databases } = setup();
    for (const filter of ['prop("Missing")', 'prop("Row.Gone") > 2', 'process.exit()'])
      expect(
        documentViewRows(d, { id: 'view', type: 'database', binding: 'places', filter }, databases),
      ).toMatchObject({ rows: [], error: expect.stringContaining('View filter') });
  });
});
