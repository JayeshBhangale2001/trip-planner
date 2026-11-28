import { rewriteConnectedReferences } from './connected-references';
import { describe, it, expect } from 'vitest';
import {
  expenseStarter,
  prepareAppRecord,
  readRecordDraft,
  type AppRecordChange,
} from './app-records';
import { fileOptions, queryFileOptions } from './app-files';
import { fileAllowed, appFilePath, appFileName, fileRule } from './app-file-policy';
import { validateAppComposition, appQueries } from './app-composition';
import { appRecordFormatter } from './app-relations';
const now = '2026-11-28T10:00:00Z';
function fixture() {
  const s = expenseStarter(),
    path = s.app.queries.transactions.path,
    files = Object.fromEntries(s.files.map((f) => [f.path, f.text])),
    db = JSON.parse(files[path]);
  db.properties.push({ id: 'receipts', name: 'Receipts', type: 'files' });
  files[path] = JSON.stringify(db);
  if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
  const field = {
    property: 'receipts',
    folder: 'Assets/Receipts',
    extensions: ['.pdf', '.png', '.txt'],
    maxBytes: 1024,
    maxItems: 2,
    required: true,
  };
  s.app.actions.save.fields.push(field);
  const assets = [
    { path: 'Assets/Receipts/train.pdf', size: 100 },
    { path: 'Assets/Receipts/photo.PNG', size: 120 },
    { path: 'Assets/Receipts/nested/note.txt', size: 80 },
    { path: 'Assets/Receipts/wrong.exe', size: 20 },
    { path: 'Assets/Receipts/large.pdf', size: 1025 },
    { path: 'Assets/Receipts2/secret.pdf', size: 5 },
  ];
  return { app: s.app, files, path, field, assets, source: () => JSON.stringify(s.app) };
}
function change(value: unknown): AppRecordChange {
  return {
    action: 'save',
    id: 'expense-file',
    mode: 'create',
    state: {},
    values: {
      name: 'Lunch',
      date: '2026-11-28',
      amount: 20,
      fee: 0,
      currency: 'INR',
      category: 'Food',
      paid: false,
      notes: '',
      receipts: value as any,
    },
  };
}
describe('native app files fields', () => {
  it('validates a configured native field and returns only matching metadata', () => {
    const s = fixture();
    expect(() => validateAppComposition(s.source(), s.files)).not.toThrow();
    const r = queryFileOptions(s.source(), s.files, s.assets, 'save', 'receipts');
    expect(r.count).toBe(3);
    expect(r.options.map((f) => f.path)).toEqual([
      'Assets/Receipts/nested/note.txt',
      'Assets/Receipts/photo.PNG',
      'Assets/Receipts/train.pdf',
    ]);
    expect(r.options.every((f) => !('text' in f) && !('base64' in f))).toBe(true);
  });
  it('searches filenames and paths case-insensitively with independent bounded paging', () => {
    const s = fixture(),
      assets = Array.from({ length: 30 }, (_, i) => ({
        path: `Assets/Receipts/${String(i).padStart(2, '0')}.pdf`,
        size: 10,
      }));
    expect(fileOptions(s.app, s.files, assets, 'save', 'receipts', '', 1)).toMatchObject({
      count: 30,
      page: 1,
      pageCount: 2,
      offset: 25,
    });
    expect(fileOptions(s.app, s.files, s.assets, 'save', 'receipts', 'PHOTO').count).toBe(1);
    expect(
      fileOptions(s.app, s.files, s.assets, 'save', 'receipts', 'missing', 9999),
    ).toMatchObject({ count: 0, page: 0, pageCount: 1, options: [] });
  });
  it('writes native path arrays without touching referenced files', () => {
    const s = fixture(),
      before = JSON.stringify(s.assets),
      op = prepareAppRecord(
        s.source(),
        s.files,
        1,
        change(['Assets/Receipts/train.pdf']),
        now,
        s.assets,
      );
    expect(JSON.parse(op.text).rows[0].values.receipts).toEqual(['Assets/Receipts/train.pdf']);
    expect(JSON.stringify(s.assets)).toBe(before);
  });
  it.each(
    [
      [],
      ['missing.pdf'],
      ['Assets/Receipts/wrong.exe'],
      ['Assets/Receipts/large.pdf'],
      ['Assets/Receipts2/secret.pdf'],
      ['Assets/Receipts/train.pdf', 'Assets/Receipts/train.pdf'],
      ['Assets/Receipts/train.pdf', 'Assets/Receipts/photo.PNG', 'Assets/Receipts/nested/note.txt'],
      'Assets/Receipts/train.pdf',
      null,
      [1],
      [['Assets/Receipts/train.pdf']],
      ['https://example.com/file.pdf'],
      ['Assets/Receipts/../secret.pdf'],
    ].map((value) => ({ value })),
  )('rejects invalid file links $value', ({ value }) => {
    const s = fixture();
    expect(() => prepareAppRecord(s.source(), s.files, 1, change(value), now, s.assets)).toThrow();
    expect(JSON.parse(s.files[s.path]).rows).toEqual([]);
  });
  it('requires an eligible current file and permits optional clearing', () => {
    const s = fixture();
    expect(() =>
      prepareAppRecord(s.source(), s.files, 1, change(['Assets/Receipts/train.pdf']), now, []),
    ).toThrow('unavailable');
    s.field.required = false;
    expect(
      JSON.parse(prepareAppRecord(s.source(), s.files, 1, change([]), now, []).text).rows[0].values
        .receipts,
    ).toEqual([]);
  });
  it('constrains folder, extension and byte policies to files fields', () => {
    const s = fixture();
    for (const bad of [
      { folder: '../outside' },
      { folder: 'https://example.com' },
      { folder: 'Assets//Receipts' },
      { extensions: ['pdf'] },
      { extensions: ['.PDF'] },
      { maxBytes: 4000001 },
      { maxBytes: 0 },
    ])
      expect(fileRule({ ...s.field, ...bad })).toBe(false);
    delete (s.field as any).folder;
    expect(() => validateAppComposition(s.source(), s.files)).toThrow();
  });
  it('rejects oversized indices, bad paging and non-file action fields', () => {
    const s = fixture();
    for (const [action, property, search, page] of [
      ['remove', 'receipts', '', 0],
      ['save', 'amount', '', 0],
      ['save', 'receipts', 'x'.repeat(201), 0],
      ['save', 'receipts', '', -1],
      ['save', 'receipts', '', 0.5],
    ] as const)
      expect(() =>
        queryFileOptions(s.source(), s.files, s.assets, action, property, search, page),
      ).toThrow();
    expect(() =>
      fileOptions(s.app, s.files, Array(10001).fill(s.assets[0]), 'save', 'receipts'),
    ).toThrow('10,000');
  });
  it('rejects protocols, hidden internal areas, traversal and noncanonical separators', () => {
    for (const path of [
      'https://x/a',
      'v1:foo',
      '/Assets/a',
      'Assets\\a',
      'Assets/../a',
      'Assets/./a',
      'Assets//a',
      ' Assets/a',
      'Assets/ a.pdf',
      '.trash/a',
      'Assets/.git/a',
      'Assets/a\n.pdf',
    ])
      expect(appFilePath(path)).toBe(false);
    expect(fileAllowed(fixture().field, { path: 'Assets/Receipts2/a.pdf', size: 2 })).toBe(false);
  });
  it('restores file-array drafts while rejecting malformed arrays and scalar substitution', () => {
    const s = fixture();
    if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
    const d = {
      id: 'draft-file',
      base: { app: 1, data: 1 },
      attempted: false,
      values: change(['Assets/Receipts/train.pdf']).values,
    };
    expect(readRecordDraft(JSON.stringify(d), s.app.actions.save.fields)?.values.receipts).toEqual([
      'Assets/Receipts/train.pdf',
    ]);
    for (const bad of [
      { ...d.values, receipts: ['../x'] },
      { ...d.values, receipts: ['x', 'x'] },
      { ...d.values, receipts: 'x' },
      { ...d.values, name: ['x'] },
    ])
      expect(() =>
        readRecordDraft(JSON.stringify({ ...d, values: bad }), s.app.actions.save.fields),
      ).toThrow('schema');
  });
  it('moves typed field folders and native file arrays while preserving literal content', () => {
    const s = fixture(),
      source = JSON.parse(
        prepareAppRecord(
          s.source(),
          s.files,
          1,
          change(['Assets/Receipts/train.pdf']),
          now,
          s.assets,
        ).text,
      );
    source.properties.push({ id: 'literal', name: 'Literal', type: 'text' });
    source.rows[0].values.literal = 'Assets/Receipts/train.pdf';
    source.trashedRows = [
      { ...source.rows[0], id: 'trashed', values: { ...source.rows[0].values } },
    ];
    const app = JSON.parse(
      rewriteConnectedReferences('Mindspace.app.json', s.source(), 'Assets', 'Media'),
    );
    expect(app.actions.save.fields.at(-1).folder).toBe('Media/Receipts');
    const moved = JSON.parse(
      rewriteConnectedReferences(s.path, JSON.stringify(source), 'Assets', 'Media'),
    );
    expect(moved.rows[0].values.receipts).toEqual(['Media/Receipts/train.pdf']);
    expect(moved.trashedRows[0].values.receipts).toEqual(['Media/Receipts/train.pdf']);
    expect(moved.rows[0].values.literal).toBe('Assets/Receipts/train.pdf');
  });
  it('displays friendly names without rewriting the stored path or reading file bytes', () => {
    const s = fixture(),
      q = appQueries(s.app, s.files, s.app.state).transactions,
      path = 'Assets/Receipts/' + 'a'.repeat(64) + '-receipt.pdf';
    expect(appFileName(path)).toBe('receipt.pdf');
    expect(appRecordFormatter(s.app, s.files).value(q, 'receipts', [path])).toBe('receipt.pdf');
    expect(path).toContain('a'.repeat(64));
  });
});
