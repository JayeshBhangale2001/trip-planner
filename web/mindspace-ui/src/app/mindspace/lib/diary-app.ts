import {
  parseDatabase,
  serializeDatabase,
  safeVaultPath,
  type Database,
  type DbRow,
} from './database';
export const APP_PATH = 'Mindspace.app.json';
export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] as const;
export type Meal = (typeof MEALS)[number];
export interface AppManifest {
  version: 1;
  kind: 'mindspace-app';
  title: string;
  recipe: 'nutrition-diary';
  entries: string;
  goals: string;
}
export interface Nutrients {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}
export interface FoodInput extends Nutrients {
  date: string;
  meal: Meal;
  food: string;
  serving: string;
  quantity: number;
}
export interface DiaryEntry extends FoodInput {
  id: string;
}
export interface AppOperation {
  kind: 'create' | 'update';
  path: string;
  text: string;
  expectedRevision?: number;
}
const num = (v: unknown, max = 100000): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max)
    throw Error('Use a finite, non-negative amount within the supported range.');
  return v;
};
export function diaryDate(v: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    v < '1900-01-01' ||
    v > '2200-12-31' ||
    new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) !== v
  )
    throw Error('Choose a valid date between 1900 and 2200.');
  return v;
}
export function localDiaryDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function shiftDiaryDate(date: string, days: number): string {
  const d = new Date(diaryDate(date) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return diaryDate(d.toISOString().slice(0, 10));
}
export function parseAppManifest(source: string): AppManifest {
  if (source.length > 10000) throw Error('App manifest is too large.');
  const m = JSON.parse(source) as AppManifest;
  if (
    m.version !== 1 ||
    m.kind !== 'mindspace-app' ||
    m.recipe !== 'nutrition-diary' ||
    typeof m.title !== 'string' ||
    !m.title.trim() ||
    m.title.length > 100
  )
    throw Error('Unsupported app manifest.');
  for (const path of [m.entries, m.goals])
    if (
      typeof path !== 'string' ||
      !safeVaultPath(path) ||
      !path.endsWith('.database.json') ||
      path === APP_PATH ||
      path.startsWith('_Archive/')
    )
      throw Error('App data must use safe, active native database paths.');
  if (m.entries === m.goals) throw Error('Entries and goals need separate databases.');
  return m;
}
export function foodInput(v: FoodInput): FoodInput {
  diaryDate(v.date);
  if (!MEALS.includes(v.meal)) throw Error('Choose a meal.');
  for (const [label, text] of [
    ['Food', v.food],
    ['Serving', v.serving],
  ])
    if (typeof text !== 'string' || !text.trim() || text.length > 200)
      throw Error(label + ' is required (up to 200 characters).');
  if (num(v.quantity, 1000) <= 0) throw Error('Quantity must be greater than zero.');
  return {
    date: v.date,
    meal: v.meal,
    quantity: v.quantity,
    food: v.food.trim(),
    serving: v.serving.trim(),
    calories: num(v.calories, 10000),
    protein: num(v.protein, 1000),
    carbs: num(v.carbs, 1000),
    fat: num(v.fat, 1000),
  };
}
const fields = {
  food: 'title',
  date: 'date',
  meal: 'select',
  serving: 'text',
  quantity: 'number',
  calories: 'number',
  protein: 'number',
  carbs: 'number',
  fat: 'number',
} as const;
function checked(source: string, goals = false): Database {
  if (source.length > 2000000)
    throw Error('App database exceeds 2 MB. Export/archive older data before continuing.');
  const db = parseDatabase(source);
  if (db.rows.length > 10000) throw Error('App database supports up to 10,000 records.');
  const required = goals
    ? {
        name: 'title',
        date: 'date',
        calories: 'number',
        protein: 'number',
        carbs: 'number',
        fat: 'number',
      }
    : fields;
  for (const [id, type] of Object.entries(required))
    if (!db.properties.some((p) => p.id === id && p.type === type))
      throw Error('App database schema changed: ' + id);
  return db;
}
export function appStarter(): { manifest: AppManifest; operations: AppOperation[] } {
  const manifest: AppManifest = {
    version: 1,
    kind: 'mindspace-app',
    title: 'My fitness',
    recipe: 'nutrition-diary',
    entries: 'Fitness/Food diary.database.json',
    goals: 'Fitness/Nutrition goals.database.json',
  };
  const create = (name: string, properties: Database['properties']): Database => ({
    version: 1,
    name,
    properties,
    rows: [],
    views: [
      {
        id: 'all',
        name: 'All records',
        type: 'table',
        filters: [],
        filterMode: 'and',
        sorts: [{ property: 'date', direction: 'desc' }],
      },
    ],
    templates: [],
  });
  const entries = create(
    'Food diary',
    Object.entries(fields).map(([id, type]) => ({
      id,
      name: id[0].toUpperCase() + id.slice(1),
      type,
      ...(id === 'meal' ? { options: [...MEALS] } : {}),
    })),
  );
  const goals = create('Nutrition goals', [
    { id: 'name', name: 'Goal', type: 'title' },
    { id: 'date', name: 'Effective date', type: 'date' },
    ...['calories', 'protein', 'carbs', 'fat'].map((id) => ({
      id,
      name: id,
      type: 'number' as const,
    })),
  ]);
  return {
    manifest,
    operations: [
      { kind: 'create', path: APP_PATH, text: JSON.stringify(manifest, null, 2) },
      { kind: 'create', path: manifest.entries, text: serializeDatabase(entries) },
      { kind: 'create', path: manifest.goals, text: serializeDatabase(goals) },
    ],
  };
}
export function diarySummary(entriesSource: string, goalsSource: string, date: string) {
  diaryDate(date);
  const db = checked(entriesSource),
    goals = checked(goalsSource, true);
  const entries: DiaryEntry[] = db.rows
    .filter((r) => r.values['date'] === date)
    .map((r) => ({ id: r.id, ...foodInput(r.values as unknown as FoodInput) }));
  const totals: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of entries)
    for (const key of Object.keys(totals) as (keyof Nutrients)[])
      totals[key] += e[key] * e.quantity;
  const candidates = goals.rows
    .filter((r) => typeof r.values['date'] === 'string' && r.values['date'] <= date)
    .sort((a, b) => String(b.values['date']).localeCompare(String(a.values['date'])));
  let goal: Nutrients | null = null;
  if (candidates[0]) {
    diaryDate(String(candidates[0].values['date']));
    goal = Object.fromEntries(
      Object.keys(totals).map((k) => [k, num(candidates[0].values[k])]),
    ) as unknown as Nutrients;
  }
  return { date, entries, totals, goal, remaining: goal ? goal.calories - totals.calories : null };
}
export type DiaryChange =
  | { kind: 'add' | 'edit'; id: string; food: FoodInput }
  | { kind: 'delete'; id: string }
  | { kind: 'goal'; date: string; nutrients: Nutrients };
export function prepareDiaryChange(
  manifestSource: string,
  source: string,
  revision: number,
  change: DiaryChange,
  now: string,
): AppOperation {
  if (!['add', 'edit', 'delete', 'goal'].includes(change.kind))
    throw Error('Unknown diary change.');
  const m = parseAppManifest(manifestSource),
    isGoal = change.kind === 'goal',
    db = checked(source, isGoal);
  if (!Number.isInteger(revision) || revision < 1)
    throw Error('Read the current file revision before saving.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write time.');
  if (isGoal) {
    const date = diaryDate(change.date),
      nutrients = Object.fromEntries(
        ['calories', 'protein', 'carbs', 'fat'].map((k) => [
          k,
          num(change.nutrients[k as keyof Nutrients], k === 'calories' ? 10000 : 1000),
        ]),
      );
    for (const k of ['calories', 'protein', 'carbs', 'fat'])
      if (!(k in nutrients)) throw Error('Set all nutrition targets explicitly.');
    if (nutrients['calories'] <= 0) throw Error('Calorie target must be greater than zero.');
    const existing = db.rows.find((r) => r.values['date'] === date);
    const row: DbRow = {
      id: existing?.id ?? 'goal-' + date,
      created: existing?.created ?? now,
      updated: now,
      values: { name: 'Daily targets', date, ...nutrients },
    };
    db.rows = existing ? db.rows.map((r) => (r.id === existing.id ? row : r)) : [...db.rows, row];
  } else {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(change.id)) throw Error('Invalid food-entry identity.');
    const existing = db.rows.find((r) => r.id === change.id);
    if (change.kind === 'add' && existing) throw Error('Entry already exists.');
    if (change.kind !== 'add' && !existing)
      throw Error('This entry was removed. Refresh the diary.');
    if (change.kind === 'delete') db.rows = db.rows.filter((r) => r.id !== change.id);
    else {
      const values = foodInput(change.food),
        row: DbRow = {
          id: change.id,
          values: { ...values },
          created: existing?.created ?? now,
          updated: now,
        };
      db.rows = existing ? db.rows.map((r) => (r.id === change.id ? row : r)) : [...db.rows, row];
    }
  }
  return {
    kind: 'update',
    path: isGoal ? m.goals : m.entries,
    text: serializeDatabase(db),
    expectedRevision: revision,
  };
}
