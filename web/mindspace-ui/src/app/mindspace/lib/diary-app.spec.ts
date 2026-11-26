import { describe, it, expect } from 'vitest';
import {
  appStarter,
  diaryDate,
  shiftDiaryDate,
  localDiaryDate,
  foodInput,
  parseAppManifest,
  prepareDiaryChange,
  diarySummary,
  type FoodInput,
} from './diary-app';
const now = '2026-11-26T10:00:00Z',
  food: FoodInput = {
    food: 'Oats',
    date: '2026-11-26',
    meal: 'Breakfast',
    serving: '40 g',
    quantity: 1.5,
    calories: 150,
    protein: 5,
    carbs: 27,
    fat: 3,
  };
const setup = () => {
  const s = appStarter();
  return {
    manifest: JSON.stringify(s.manifest),
    entries: s.operations[1].text,
    goals: s.operations[2].text,
  };
};
describe('native diary app', () => {
  it('starts empty without assumed goals or historical entries', () => {
    const s = setup(),
      d = diarySummary(s.entries, s.goals, food.date);
    expect(d.entries).toEqual([]);
    expect(d.goal).toBeNull();
    expect(d.remaining).toBeNull();
    expect(appStarter().operations.every((o) => o.kind === 'create')).toBe(true);
  });
  it('scales per-serving snapshots without rounding intermediate totals', () => {
    const s = setup(),
      op = prepareDiaryChange(s.manifest, s.entries, 1, { kind: 'add', id: 'a', food }, now),
      d = diarySummary(op.text, s.goals, food.date);
    expect(d.totals).toEqual({ calories: 225, protein: 7.5, carbs: 40.5, fat: 4.5 });
    expect(d.entries[0].calories).toBe(150);
    expect(diarySummary(op.text, s.goals, '2026-11-25').entries).toEqual([]);
    expect(op.expectedRevision).toBe(1);
  });
  it('edits/removes one stable entry and preserves legitimate repeated servings', () => {
    const s = setup();
    let source = prepareDiaryChange(
      s.manifest,
      s.entries,
      1,
      { kind: 'add', id: 'a', food },
      now,
    ).text;
    source = prepareDiaryChange(s.manifest, source, 2, { kind: 'add', id: 'b', food }, now).text;
    source = prepareDiaryChange(
      s.manifest,
      source,
      3,
      { kind: 'edit', id: 'a', food: { ...food, quantity: 2 } },
      now,
    ).text;
    source = prepareDiaryChange(s.manifest, source, 4, { kind: 'delete', id: 'b' }, now).text;
    expect(diarySummary(source, s.goals, food.date).totals.calories).toBe(300);
    expect(() =>
      prepareDiaryChange(s.manifest, source, 5, { kind: 'add', id: 'a', food }, now),
    ).toThrow('already exists');
    expect(() =>
      prepareDiaryChange(s.manifest, source, 5, { kind: 'delete', id: 'missing' }, now),
    ).toThrow('removed');
  });
  it('selects effective dated targets without changing earlier days', () => {
    const s = setup();
    let goals = prepareDiaryChange(
      s.manifest,
      s.goals,
      1,
      {
        kind: 'goal',
        date: '2026-11-01',
        nutrients: { calories: 2100, protein: 120, carbs: 250, fat: 65 },
      },
      now,
    ).text;
    goals = prepareDiaryChange(
      s.manifest,
      goals,
      2,
      {
        kind: 'goal',
        date: '2026-11-26',
        nutrients: { calories: 2200, protein: 130, carbs: 250, fat: 70 },
      },
      now,
    ).text;
    expect(diarySummary(s.entries, goals, '2026-11-25').goal?.calories).toBe(2100);
    expect(diarySummary(s.entries, goals, '2026-11-26').remaining).toBe(2200);
    expect(diarySummary(s.entries, goals, '2026-10-31').goal).toBeNull();
  });
  it.each(['2026-02-29', '2026-13-01', '2026-01-32', '0000-01-01', 'not-a-date'])(
    'rejects invalid diary date %s',
    (v) => expect(() => diaryDate(v)).toThrow(),
  );
  it('handles leap days and local diary dates without UTC drift', () => {
    expect(shiftDiaryDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftDiaryDate('2026-01-01', -1)).toBe('2025-12-31');
    const d = new Date(2026, 10, 26, 23, 30);
    expect(localDiaryDate(d)).toBe('2026-11-26');
  });
  it.each([
    { quantity: 0 },
    { calories: -1 },
    { protein: Infinity },
    { fat: NaN },
    { food: '' },
    { meal: 'Other' },
    { carbs: 1001 },
  ])('rejects invalid entry %j', (bad) =>
    expect(() => foodInput({ ...food, ...bad } as FoodInput)).toThrow(),
  );
  it('rejects traversal, archive bindings and changed schemas', () => {
    const s = setup(),
      m = JSON.parse(s.manifest);
    expect(() =>
      parseAppManifest(JSON.stringify({ ...m, entries: '../other.database.json' })),
    ).toThrow();
    expect(() =>
      parseAppManifest(JSON.stringify({ ...m, entries: '_Archive/old.database.json' })),
    ).toThrow();
    const db = JSON.parse(s.entries);
    db.properties = [];
    expect(() => diarySummary(JSON.stringify(db), s.goals, food.date)).toThrow();
  });
  it('requires a fresh revision and finite explicit goals', () => {
    const s = setup();
    expect(() =>
      prepareDiaryChange(s.manifest, s.entries, 0, { kind: 'add', id: 'a', food }, now),
    ).toThrow('revision');
    expect(() =>
      prepareDiaryChange(
        s.manifest,
        s.goals,
        1,
        { kind: 'goal', date: food.date, nutrients: { calories: 0, protein: 0, carbs: 0, fat: 0 } },
        now,
      ),
    ).toThrow('greater than zero');
  });
});
