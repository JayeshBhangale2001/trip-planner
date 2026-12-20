import {
  parseDatabase,
  serializeDatabase,
  type Database,
  type DbProperty,
  type DbRow,
} from './database';
import { diaryDate, localDiaryDate, shiftDiaryDate } from './diary-app';

export const FITNESS_FOLDER = 'Fitness';
export const FITNESS_FILES = {
  foods: 'Fitness/Foods.database.json',
  servings: 'Fitness/Servings.database.json',
  diary: 'Fitness/Diary.database.json',
  goals: 'Fitness/Goals.database.json',
  weight: 'Fitness/Weight.database.json',
  water: 'Fitness/Water.database.json',
  exercise: 'Fitness/Exercise.database.json',
  recipes: 'Fitness/Recipes.database.json',
  recipeItems: 'Fitness/Recipe items.database.json',
  recents: 'Fitness/Recents.database.json',
  favorites: 'Fitness/Favorites.database.json',
} as const;

export const FP_MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const;
export type FpMeal = (typeof FP_MEALS)[number];

export const FP_API_UNITS = ['g', 'ml', 'piece', 'cup'] as const;
export type FpApiUnit = (typeof FP_API_UNITS)[number];

export type FoodSource = 'mindspace' | 'usda' | 'off' | 'custom';
export type FoodBasis = 'per_100_g' | 'per_100_ml';

export interface Nutrients {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FoodItem extends Nutrients {
  id: string;
  name: string;
  brand: string;
  source: FoodSource;
  sourceId: string;
  verified: boolean;
  incomplete: boolean;
  basis: FoodBasis;
  aliases: string[];
}

export interface ServingOption {
  id: string;
  foodId: string;
  label: string;
  grams: number;
}

export interface DiaryRow extends Nutrients {
  id: string;
  date: string;
  meal: FpMeal;
  mealUnspecified: boolean;
  foodId: string | null;
  label: string;
  quantity: number;
  unit: string;
  grams: number;
  source: string;
  estimate: boolean;
  note: string;
}

export interface ExerciseRow {
  id: string;
  date: string;
  name: string;
  minutes: number;
  calories: number | null;
}

export interface WeightRow {
  id: string;
  date: string;
  kg: number;
}

export interface WaterRow {
  id: string;
  date: string;
  ml: number;
}

export interface FitnessOperation {
  kind: 'create' | 'update';
  path: string;
  text: string;
  expectedRevision?: number;
}

export interface FitnessFilesInput {
  foods?: string;
  servings?: string;
  diary?: string;
  goals?: string;
  weight?: string;
  water?: string;
  exercise?: string;
  recipes?: string;
  recipeItems?: string;
  recents?: string;
  favorites?: string;
}

export interface FitnessRevisions {
  diary?: number;
  recents?: number;
  goals?: number;
  weight?: number;
  water?: number;
  exercise?: number;
  foods?: number;
  servings?: number;
  favorites?: number;
}

export interface LogFoodItemInput {
  text?: string;
  food_id?: string;
  quantity: number;
  unit: string;
  meal?: string;
  estimate?: boolean;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  note?: string;
}

export interface LogFoodInput {
  date: string;
  items: LogFoodItemInput[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round0 = (n: number) => Math.round(n);

function num(v: unknown, label: string, max = 100000): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) {
    throw Error(`${label} must be a finite number between 0 and ${max}.`);
  }
  return v;
}

function posNum(v: unknown, label: string, max = 10000): number {
  const n = num(v, label, max);
  if (n <= 0) throw Error(`${label} must be greater than zero.`);
  return n;
}

function makeDb(name: string, properties: DbProperty[], rows: DbRow[] = []): Database {
  return {
    version: 1,
    name,
    properties,
    rows,
    views: [
      {
        id: 'all',
        name: 'All records',
        type: 'table',
        filters: [],
        sorts: [],
        filterMode: 'and',
      },
    ],
    templates: [],
  };
}

interface SeedFoodSpec {
  id: string;
  name: string;
  brand?: string;
  basis?: FoodBasis;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  aliases?: string;
  servings: { label: string; grams: number }[];
}

const SEED_NOW = '2026-12-06T00:00:00.000Z';

const SEED_FOODS: SeedFoodSpec[] = [
  {
    id: 'food-paneer',
    name: 'Paneer',
    calories: 265,
    protein: 18.3,
    carbs: 1.2,
    fat: 20.8,
    aliases: 'paneer raw,cottage cheese',
    servings: [
      { label: '100 g', grams: 100 },
      { label: 'cup', grams: 150 },
      { label: 'piece', grams: 30 },
    ],
  },
  {
    id: 'food-peanut-butter',
    name: 'Peanut butter',
    calories: 588,
    protein: 25,
    carbs: 20,
    fat: 50,
    aliases: 'peanut butter unsweetened,pb',
    servings: [
      { label: '100 g', grams: 100 },
      { label: 'tbsp', grams: 16 },
      { label: 'cup', grams: 250 },
    ],
  },
  {
    id: 'food-roti',
    name: 'Roti',
    calories: 297,
    protein: 9.8,
    carbs: 55.8,
    fat: 3.7,
    aliases: 'rotis,chapati,phulka,whole wheat roti',
    servings: [
      { label: 'roti', grams: 35 },
      { label: 'piece', grams: 35 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-dal-tadka',
    name: 'Dal tadka',
    calories: 120,
    protein: 6,
    carbs: 16,
    fat: 3.5,
    aliases: 'dal,yellow dal,toor dal',
    servings: [
      { label: 'bowl', grams: 150 },
      { label: 'cup', grams: 200 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-poha',
    name: 'Poha',
    calories: 180,
    protein: 3.5,
    carbs: 32,
    fat: 4,
    aliases: 'kanda poha,flattened rice',
    servings: [
      { label: 'plate', grams: 150 },
      { label: 'cup', grams: 160 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-masala-chai',
    name: 'Masala chai',
    basis: 'per_100_ml',
    calories: 50,
    protein: 1.8,
    carbs: 6.2,
    fat: 1.8,
    aliases: 'chai,tea with milk',
    servings: [
      { label: 'cup', grams: 200 },
      { label: '100 ml', grams: 100 },
    ],
  },
  {
    id: 'food-banana',
    name: 'Banana',
    calories: 89,
    protein: 1.1,
    carbs: 22.8,
    fat: 0.3,
    aliases: 'bananas,kela',
    servings: [
      { label: 'piece', grams: 118 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-oats',
    name: 'Rolled oats',
    calories: 379,
    protein: 13.2,
    carbs: 67.7,
    fat: 6.5,
    aliases: 'oats,oatmeal',
    servings: [
      { label: 'cup', grams: 80 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-rice',
    name: 'White rice, cooked',
    calories: 130,
    protein: 2.7,
    carbs: 28.2,
    fat: 0.3,
    aliases: 'cooked rice,steamed rice,rice',
    servings: [
      { label: 'cup', grams: 158 },
      { label: 'bowl', grams: 150 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-egg',
    name: 'Boiled egg',
    calories: 155,
    protein: 12.6,
    carbs: 1.1,
    fat: 10.6,
    aliases: 'egg,eggs,whole egg',
    servings: [
      { label: 'piece', grams: 50 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-curd',
    name: 'Plain curd',
    calories: 60,
    protein: 3.1,
    carbs: 4.7,
    fat: 3.3,
    aliases: 'curd,dahi,yogurt',
    servings: [
      { label: 'cup', grams: 200 },
      { label: 'bowl', grams: 150 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-milk',
    name: 'Whole milk',
    basis: 'per_100_ml',
    calories: 61,
    protein: 3.2,
    carbs: 4.8,
    fat: 3.3,
    aliases: 'cow milk,dairy milk',
    servings: [
      { label: 'cup', grams: 240 },
      { label: '100 ml', grams: 100 },
    ],
  },
  {
    id: 'food-toned-milk',
    name: 'Toned milk',
    basis: 'per_100_ml',
    calories: 59,
    protein: 3.0,
    carbs: 4.7,
    fat: 3.0,
    aliases: 'low fat milk',
    servings: [
      { label: 'cup', grams: 240 },
      { label: '100 ml', grams: 100 },
    ],
  },
  {
    id: 'food-cheddar',
    name: 'Cheddar cheese',
    calories: 403,
    protein: 25,
    carbs: 1.3,
    fat: 33,
    aliases: 'cheddar',
    servings: [
      { label: 'piece', grams: 28 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-black-tea',
    name: 'Black tea',
    basis: 'per_100_ml',
    calories: 1,
    protein: 0,
    carbs: 0.3,
    fat: 0,
    aliases: 'plain tea,unsweetened tea',
    servings: [
      { label: 'cup', grams: 200 },
      { label: '100 ml', grams: 100 },
    ],
  },
  {
    id: 'food-green-tea',
    name: 'Green tea',
    basis: 'per_100_ml',
    calories: 1,
    protein: 0,
    carbs: 0.2,
    fat: 0,
    aliases: 'herbal green tea',
    servings: [
      { label: 'cup', grams: 200 },
      { label: '100 ml', grams: 100 },
    ],
  },
  {
    id: 'food-chicken-breast',
    name: 'Chicken breast, cooked',
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    aliases: 'chicken breast,grilled chicken',
    servings: [
      { label: 'piece', grams: 120 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-bar-choc',
    name: 'Chocolate protein bar',
    brand: 'PeakFuel',
    calories: 380,
    protein: 32,
    carbs: 36,
    fat: 12,
    aliases: 'protein bar',
    servings: [
      { label: 'piece', grams: 60 },
      { label: '100 g', grams: 100 },
    ],
  },
  {
    id: 'food-bar-peanut',
    name: 'Peanut crunch protein bar',
    brand: 'NutriCo',
    calories: 410,
    protein: 30,
    carbs: 34,
    fat: 16,
    aliases: 'protein bar',
    servings: [
      { label: 'piece', grams: 60 },
      { label: '100 g', grams: 100 },
    ],
  },
];

function buildStarterDatabases() {
  const foodRows: DbRow[] = [];
  const servingRows: DbRow[] = [];

  for (const spec of SEED_FOODS) {
    foodRows.push({
      id: spec.id,
      created: SEED_NOW,
      updated: SEED_NOW,
      values: {
        name: spec.name,
        brand: spec.brand ?? '',
        source: 'mindspace',
        sourceId: spec.id,
        verified: true,
        incomplete: false,
        basis: spec.basis ?? 'per_100_g',
        calories: spec.calories,
        protein: spec.protein,
        carbs: spec.carbs,
        fat: spec.fat,
        aliases: spec.aliases ?? '',
      },
    });
    spec.servings.forEach((s, idx) => {
      servingRows.push({
        id: `srv-${spec.id.replace(/^food-/, '')}-${idx + 1}`,
        created: SEED_NOW,
        updated: SEED_NOW,
        values: {
          title: `${spec.name} — ${s.label}`,
          food: [spec.id],
          label: s.label,
          grams: s.grams,
        },
      });
    });
  }

  const foods = makeDb(
    'Foods',
    [
      { id: 'name', name: 'Name', type: 'title' },
      { id: 'brand', name: 'Brand', type: 'text' },
      { id: 'source', name: 'Source', type: 'select', options: ['mindspace', 'usda', 'off', 'custom'] },
      { id: 'sourceId', name: 'Source ID', type: 'text' },
      { id: 'verified', name: 'Verified', type: 'checkbox' },
      { id: 'incomplete', name: 'Incomplete', type: 'checkbox' },
      { id: 'basis', name: 'Basis', type: 'select', options: ['per_100_g', 'per_100_ml'] },
      { id: 'calories', name: 'Calories', type: 'number' },
      { id: 'protein', name: 'Protein', type: 'number' },
      { id: 'carbs', name: 'Carbs', type: 'number' },
      { id: 'fat', name: 'Fat', type: 'number' },
      { id: 'aliases', name: 'Aliases', type: 'text' },
    ],
    foodRows,
  );

  const servings = makeDb(
    'Servings',
    [
      { id: 'title', name: 'Serving', type: 'title' },
      { id: 'food', name: 'Food', type: 'relation', database: FITNESS_FILES.foods },
      { id: 'label', name: 'Label', type: 'text' },
      { id: 'grams', name: 'Grams', type: 'number' },
    ],
    servingRows,
  );

  const diary = makeDb('Diary', [
    { id: 'label', name: 'Label', type: 'title' },
    { id: 'date', name: 'Date', type: 'date' },
    { id: 'meal', name: 'Meal', type: 'select', options: [...FP_MEALS] },
    { id: 'mealUnspecified', name: 'Meal unspecified', type: 'checkbox' },
    { id: 'food', name: 'Food', type: 'relation', database: FITNESS_FILES.foods },
    { id: 'quantity', name: 'Quantity', type: 'number' },
    { id: 'unit', name: 'Unit', type: 'text' },
    { id: 'grams', name: 'Grams', type: 'number' },
    { id: 'calories', name: 'Calories', type: 'number' },
    { id: 'protein', name: 'Protein', type: 'number' },
    { id: 'carbs', name: 'Carbs', type: 'number' },
    { id: 'fat', name: 'Fat', type: 'number' },
    { id: 'source', name: 'Source', type: 'text' },
    { id: 'estimate', name: 'Estimate', type: 'checkbox' },
    { id: 'note', name: 'Note', type: 'text' },
  ]);

  const goals = makeDb('Goals', [
    { id: 'name', name: 'Goal', type: 'title' },
    { id: 'date', name: 'Date', type: 'date' },
    { id: 'calories', name: 'Calories', type: 'number' },
    { id: 'protein', name: 'Protein', type: 'number' },
    { id: 'carbs', name: 'Carbs', type: 'number' },
    { id: 'fat', name: 'Fat', type: 'number' },
  ]);

  const weight = makeDb('Weight', [
    { id: 'name', name: 'Entry', type: 'title' },
    { id: 'date', name: 'Date', type: 'date' },
    { id: 'kg', name: 'Weight (kg)', type: 'number' },
  ]);

  const water = makeDb('Water', [
    { id: 'name', name: 'Entry', type: 'title' },
    { id: 'date', name: 'Date', type: 'date' },
    { id: 'ml', name: 'Volume (ml)', type: 'number' },
  ]);

  const exercise = makeDb('Exercise', [
    { id: 'name', name: 'Activity', type: 'title' },
    { id: 'date', name: 'Date', type: 'date' },
    { id: 'minutes', name: 'Minutes', type: 'number' },
    { id: 'calories', name: 'Calories', type: 'number' },
  ]);

  const recipes = makeDb('Recipes', [
    { id: 'name', name: 'Name', type: 'title' },
    { id: 'servings', name: 'Servings', type: 'number' },
  ]);

  const recipeItems = makeDb('Recipe items', [
    { id: 'name', name: 'Item', type: 'title' },
    { id: 'recipe', name: 'Recipe', type: 'relation', database: FITNESS_FILES.recipes },
    { id: 'food', name: 'Food', type: 'relation', database: FITNESS_FILES.foods },
    { id: 'quantity', name: 'Quantity', type: 'number' },
    { id: 'unit', name: 'Unit', type: 'text' },
  ]);

  const recents = makeDb('Recents', [
    { id: 'name', name: 'Food', type: 'title' },
    { id: 'food', name: 'Food item', type: 'relation', database: FITNESS_FILES.foods },
    { id: 'lastUsed', name: 'Last used', type: 'text' },
    { id: 'count', name: 'Count', type: 'number' },
  ]);

  const favorites = makeDb('Favorites', [
    { id: 'name', name: 'Food', type: 'title' },
    { id: 'food', name: 'Food item', type: 'relation', database: FITNESS_FILES.foods },
  ]);

  return {
    [FITNESS_FILES.foods]: foods,
    [FITNESS_FILES.servings]: servings,
    [FITNESS_FILES.diary]: diary,
    [FITNESS_FILES.goals]: goals,
    [FITNESS_FILES.weight]: weight,
    [FITNESS_FILES.water]: water,
    [FITNESS_FILES.exercise]: exercise,
    [FITNESS_FILES.recipes]: recipes,
    [FITNESS_FILES.recipeItems]: recipeItems,
    [FITNESS_FILES.recents]: recents,
    [FITNESS_FILES.favorites]: favorites,
  };
}

export function fitnessPalStarter(existingPaths: string[] = []): { operations: FitnessOperation[] } {
  const existing = new Set(existingPaths);
  const dbs = buildStarterDatabases();
  const operations: FitnessOperation[] = [];
  for (const path of Object.values(FITNESS_FILES)) {
    if (!existing.has(path)) {
      operations.push({
        kind: 'create',
        path,
        text: serializeDatabase(dbs[path]),
      });
    }
  }
  return { operations };
}

function readDb(source: string | undefined, fallbackName: string): Database {
  if (!source || !source.trim()) {
    const dbs = buildStarterDatabases();
    const match = Object.values(dbs).find((d) => d.name === fallbackName);
    if (match) return match;
    throw Error(`Missing database ${fallbackName}.`);
  }
  return parseDatabase(source);
}

export function parseFoods(foodsSource?: string, servingsSource?: string): {
  foods: FoodItem[];
  servings: ServingOption[];
} {
  const fdb = readDb(foodsSource, 'Foods');
  const sdb = readDb(servingsSource, 'Servings');
  const foods: FoodItem[] = fdb.rows.map((r) => {
    const rawAliases = String(r.values['aliases'] ?? '');
    const aliases = rawAliases
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      id: r.id,
      name: String(r.values['name'] ?? ''),
      brand: String(r.values['brand'] ?? ''),
      source: (String(r.values['source'] ?? 'mindspace') as FoodSource) || 'mindspace',
      sourceId: String(r.values['sourceId'] ?? r.id),
      verified: Boolean(r.values['verified']),
      incomplete: Boolean(r.values['incomplete']),
      basis: r.values['basis'] === 'per_100_ml' ? 'per_100_ml' : 'per_100_g',
      calories: Number(r.values['calories'] ?? 0),
      protein: Number(r.values['protein'] ?? 0),
      carbs: Number(r.values['carbs'] ?? 0),
      fat: Number(r.values['fat'] ?? 0),
      aliases,
    };
  });
  const servings: ServingOption[] = [];
  for (const r of sdb.rows) {
    const rel = r.values['food'];
    const foodId = Array.isArray(rel) ? String(rel[0] ?? '') : typeof rel === 'string' ? rel : '';
    const grams = Number(r.values['grams'] ?? 0);
    if (foodId && Number.isFinite(grams) && grams > 0) {
      servings.push({
        id: r.id,
        foodId,
        label: String(r.values['label'] ?? 'serving'),
        grams,
      });
    }
  }
  return { foods, servings };
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export function searchFoods(
  foodsSource: string | undefined,
  servingsSource: string | undefined,
  query: string,
  limit = 20,
) {
  const clamped = Math.max(1, Math.min(20, Math.floor(limit || 20)));
  const q = (query ?? '').trim().toLowerCase();
  const qWords = wordsOf(q);
  const { foods, servings } = parseFoods(foodsSource, servingsSource);
  const servingsFor = (id: string) => servings.filter((s) => s.foodId === id);

  const scored = foods
    .map((f) => {
      const nameL = f.name.toLowerCase();
      const aliasL = f.aliases.map((a) => a.toLowerCase());
      const nameWords = new Set(wordsOf(f.name));
      const aliasWords = new Set(f.aliases.flatMap(wordsOf));
      const allWords = new Set([...nameWords, ...wordsOf(f.brand), ...aliasWords]);
      let score = 0;
      if (!q) score = 1;
      else if (nameL === q) score = 100;
      else if (aliasL.includes(q)) score = 90;
      else if (qWords.length > 0 && qWords.every((w) => nameWords.has(w))) score = 70;
      else if (qWords.length > 0 && qWords.every((w) => aliasWords.has(w))) score = 50;
      else if (qWords.length > 0 && qWords.every((w) => allWords.has(w))) score = 30;
      return { food: f, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name))
    .slice(0, clamped);

  return {
    query: query ?? '',
    results: scored.map(({ food }) => ({
      id: food.id,
      name: food.name,
      brand: food.brand || null,
      source: food.source,
      verified: food.verified,
      incomplete: food.incomplete,
      basis: food.basis,
      calories_per_100: food.calories,
      protein_per_100: food.protein,
      carbs_per_100: food.carbs,
      fat_per_100: food.fat,
      servings: servingsFor(food.id).map((s) => ({ id: s.id, label: s.label, grams: s.grams })),
    })),
  };
}

function resolveFoodMatch(foods: FoodItem[], text: string): { status: 'clear'; food: FoodItem } | { status: 'ambiguous'; candidates: FoodItem[] } | { status: 'unresolved' } {
  const q = text.trim().toLowerCase();
  if (!q) return { status: 'unresolved' };

  const exactName = foods.filter((f) => f.name.toLowerCase() === q);
  if (exactName.length === 1) return { status: 'clear', food: exactName[0] };
  if (exactName.length > 1) return { status: 'ambiguous', candidates: exactName.slice(0, 8) };

  const exactAlias = foods.filter((f) => f.aliases.some((a) => a.toLowerCase() === q));
  if (exactAlias.length === 1) return { status: 'clear', food: exactAlias[0] };
  if (exactAlias.length > 1) return { status: 'ambiguous', candidates: exactAlias.slice(0, 8) };

  const qWords = wordsOf(q);
  if (qWords.length === 0) return { status: 'unresolved' };
  const hits = foods.filter((f) => {
    const wordSet = new Set(wordsOf(`${f.name} ${f.brand} ${f.aliases.join(' ')}`));
    return qWords.every((w) => wordSet.has(w));
  });
  if (hits.length === 0) return { status: 'unresolved' };
  // Only exact name or exact alias matches auto-pick; any other whole-word match returns choices.
  return { status: 'ambiguous', candidates: hits.slice(0, 8) };
}

function resolveUnitGrams(
  food: FoodItem,
  servings: ServingOption[],
  quantity: number,
  unitRaw: string,
  allowCustomServingLabel: boolean,
): { unit: string; grams: number } {
  const u = unitRaw.trim().toLowerCase();
  if (!allowCustomServingLabel && !FP_API_UNITS.includes(u as FpApiUnit)) {
    throw Error(`Unsupported unit "${unitRaw}". Use g, ml, piece, or cup.`);
  }
  const foodServings = servings.filter((s) => s.foodId === food.id);
  if (u === 'g') {
    if (food.basis === 'per_100_g') return { unit: 'g', grams: round1(quantity) };
    const match = foodServings.find((s) => s.label.toLowerCase() === 'g');
    if (match) return { unit: 'g', grams: round1(quantity * match.grams) };
    throw Error(`"${food.name}" is measured by volume (ml) and has no gram conversion.`);
  }
  if (u === 'ml') {
    if (food.basis === 'per_100_ml') return { unit: 'ml', grams: round1(quantity) };
    const match = foodServings.find((s) => s.label.toLowerCase() === 'ml');
    if (match) return { unit: 'ml', grams: round1(quantity * match.grams) };
    throw Error(`"${food.name}" is measured by weight (g) and has no ml conversion.`);
  }
  if (u === '100 g') return { unit: '100 g', grams: round1(quantity * 100) };
  if (u === '100 ml') return { unit: '100 ml', grams: round1(quantity * 100) };

  const exactServing = foodServings.find((s) => s.label.toLowerCase() === u);
  if (exactServing) {
    return { unit: u, grams: round1(quantity * exactServing.grams) };
  }
  if (u === 'piece') {
    const foodNamed = foodServings.find((s) => {
      const sl = s.label.toLowerCase();
      return sl === food.name.toLowerCase() || food.aliases.some((a) => a.toLowerCase() === sl);
    });
    if (foodNamed) return { unit: 'piece', grams: round1(quantity * foodNamed.grams) };
    throw Error(`"${food.name}" has no piece serving weight and cannot be scaled.`);
  }
  throw Error(`"${food.name}" has no "${unitRaw}" serving weight.`);
}

function normalizeMeal(mealRaw?: string): { meal: FpMeal; mealUnspecified: boolean } {
  if (!mealRaw || !mealRaw.trim()) return { meal: 'snacks', mealUnspecified: true };
  const m = mealRaw.trim().toLowerCase();
  if (!FP_MEALS.includes(m as FpMeal)) {
    throw Error(`Meal must be breakfast, lunch, dinner, or snacks.`);
  }
  return { meal: m as FpMeal, mealUnspecified: false };
}

function nextId(prefix: string, now: string, index: number, existingIds: Set<string>): string {
  const stamp = now.replace(/[^0-9]/g, '').slice(0, 17) || '0';
  let seq = index + 1;
  let candidate = `${prefix}-${stamp}-${seq}`;
  while (existingIds.has(candidate)) {
    seq += 1;
    candidate = `${prefix}-${stamp}-${seq}`;
  }
  existingIds.add(candidate);
  return candidate;
}

export function resolveAndPrepareLogFood(
  files: FitnessFilesInput,
  revisions: FitnessRevisions,
  input: LogFoodInput,
  now: string,
  options: { allowCustomServingLabel?: boolean; createMissingStarter?: boolean; existingPaths?: string[] } = {},
) {
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const date = diaryDate(input.date);
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 20) {
    throw Error('Provide 1 to 20 items to log.');
  }

  const diaryDb = readDb(files.diary, 'Diary');
  const recentsDb = readDb(files.recents, 'Recents');
  const { foods, servings } = parseFoods(files.foods, files.servings);

  const resolvedEntries: {
    index: number;
    status: 'clear' | 'ambiguous' | 'unresolved' | 'error';
    text: string;
    message?: string;
    quantity?: number;
    unit?: string;
    meal?: string;
    candidates?: { id: string; name: string; brand: string | null; kcal_per_100g: number }[];
    entry?: DiaryRow;
  }[] = [];

  const existingIds = new Set(diaryDb.rows.map((r) => r.id));

  for (let i = 0; i < input.items.length; i++) {
    const item = input.items[i]!;
    const qty = posNum(item.quantity, 'Quantity', 10000);
    const labelText = (item.text ?? '').trim();
    const { meal, mealUnspecified } = normalizeMeal(item.meal);

    let food: FoodItem | null = null;
    if (item.food_id) {
      food = foods.find((f) => f.id === item.food_id) ?? null;
      if (!food) {
        resolvedEntries.push({
          index: i,
          status: 'unresolved',
          text: labelText || item.food_id,
          message: `Unknown food_id "${item.food_id}".`,
        });
        continue;
      }
    } else if (item.estimate) {
      const hasAllNutrients =
        typeof item.calories === 'number' &&
        Number.isFinite(item.calories) &&
        item.calories >= 0 &&
        typeof item.protein === 'number' &&
        Number.isFinite(item.protein) &&
        item.protein >= 0 &&
        typeof item.carbs === 'number' &&
        Number.isFinite(item.carbs) &&
        item.carbs >= 0 &&
        typeof item.fat === 'number' &&
        Number.isFinite(item.fat) &&
        item.fat >= 0;
      if (!hasAllNutrients) {
        resolvedEntries.push({
          index: i,
          status: 'error',
          text: labelText,
          message: 'Estimate rows require estimate: true and all four nutrients (calories, protein, carbs, fat).',
        });
        continue;
      }
      const calories = num(item.calories, 'Estimate calories', 10000);
      const protein = num(item.protein, 'Estimate protein', 1000);
      const carbs = num(item.carbs, 'Estimate carbs', 1000);
      const fat = num(item.fat, 'Estimate fat', 1000);
      const u = (item.unit ?? '').trim().toLowerCase();
      if (!options.allowCustomServingLabel && !FP_API_UNITS.includes(u as FpApiUnit)) {
        resolvedEntries.push({
          index: i,
          status: 'error',
          text: labelText,
          message: `Unsupported unit "${item.unit}". Use g, ml, piece, or cup.`,
        });
        continue;
      }
      const id = nextId('d', now, i, existingIds);
      resolvedEntries.push({
        index: i,
        status: 'clear',
        text: labelText,
        entry: {
          id,
          date,
          meal,
          mealUnspecified,
          foodId: null,
          label: labelText || 'Estimated food',
          quantity: qty,
          unit: u || 'piece',
          grams: 0,
          calories: round0(calories),
          protein: round1(protein),
          carbs: round1(carbs),
          fat: round1(fat),
          source: 'estimate',
          estimate: true,
          note: (item.note ?? '').trim(),
        },
      });
      continue;
    } else {
      const match = resolveFoodMatch(foods, labelText);
      if (match.status === 'ambiguous') {
        resolvedEntries.push({
          index: i,
          status: 'ambiguous',
          text: labelText,
          quantity: qty,
          unit: (item.unit ?? '').trim().toLowerCase(),
          meal,
          candidates: match.candidates.map((c) => ({
            id: c.id,
            name: c.name,
            brand: c.brand || null,
            kcal_per_100g: c.calories,
          })),
        });
        continue;
      }
      if (match.status === 'unresolved') {
        resolvedEntries.push({
          index: i,
          status: 'unresolved',
          text: labelText,
          message: `No catalog match for "${labelText}".`,
        });
        continue;
      }
      food = match.food;
    }

    try {
      const { unit, grams } = resolveUnitGrams(
        food,
        servings,
        qty,
        item.unit,
        !!options.allowCustomServingLabel,
      );
      const scale = grams / 100;
      const id = nextId('d', now, i, existingIds);
      resolvedEntries.push({
        index: i,
        status: 'clear',
        text: labelText || food.name,
        entry: {
          id,
          date,
          meal,
          mealUnspecified,
          foodId: food.id,
          label: food.name,
          quantity: qty,
          unit,
          grams,
          calories: round0(food.calories * scale),
          protein: round1(food.protein * scale),
          carbs: round1(food.carbs * scale),
          fat: round1(food.fat * scale),
          source: food.source,
          estimate: false,
          note: (item.note ?? '').trim(),
        },
      });
    } catch (err) {
      resolvedEntries.push({
        index: i,
        status: 'error',
        text: labelText || food.name,
        message: (err as Error).message,
      });
    }
  }

  const blocked = resolvedEntries.some((r) => r.status !== 'clear');
  if (blocked) {
    return {
      status: 'needs_input' as const,
      wrote: false,
      date,
      items: resolvedEntries.map((r) =>
        r.status === 'clear'
          ? {
              text: r.text,
              status: 'resolved' as const,
              food_id: r.entry!.foodId,
              label: r.entry!.label,
              quantity: r.entry!.quantity,
              unit: r.entry!.unit,
              calories: r.entry!.calories,
            }
          : r.status === 'ambiguous'
            ? {
                text: r.text,
                status: 'ambiguous' as const,
                quantity: r.quantity,
                unit: r.unit,
                meal: r.meal,
                candidates: r.candidates!,
              }
            : {
                text: r.text,
                status: r.status,
                message: r.message ?? 'Unresolved food item.',
              },
      ),
      operations: [] as FitnessOperation[],
    };
  }

  const diaryMissing = !files.diary || !files.diary.trim();
  const recentsMissing = !files.recents || !files.recents.trim();
  if (!diaryMissing && (!Number.isInteger(revisions.diary) || (revisions.diary ?? 0) < 1)) {
    throw Error('Current diary file revision is required.');
  }

  const newRows: DbRow[] = resolvedEntries.map((r) => {
    const e = r.entry!;
    return {
      id: e.id,
      created: now,
      updated: now,
      values: {
        label: e.label,
        date: e.date,
        meal: e.meal,
        mealUnspecified: e.mealUnspecified,
        food: e.foodId ? [e.foodId] : [],
        quantity: e.quantity,
        unit: e.unit,
        grams: e.grams,
        calories: e.calories,
        protein: e.protein,
        carbs: e.carbs,
        fat: e.fat,
        source: e.source,
        estimate: e.estimate,
        note: e.note,
      },
    };
  });

  diaryDb.rows = [...diaryDb.rows, ...newRows];

  const operations: FitnessOperation[] = [];
  if (options.createMissingStarter) {
    const existingSet = new Set(options.existingPaths ?? []);
    const starterOps = fitnessPalStarter([...existingSet]).operations;
    for (const sop of starterOps) {
      if (sop.path !== FITNESS_FILES.diary && sop.path !== FITNESS_FILES.recents) {
        operations.push(sop);
      }
    }
  }

  operations.push(
    diaryMissing
      ? {
          kind: 'create',
          path: FITNESS_FILES.diary,
          text: serializeDatabase(diaryDb),
        }
      : {
          kind: 'update',
          path: FITNESS_FILES.diary,
          text: serializeDatabase(diaryDb),
          expectedRevision: revisions.diary,
        },
  );

  // Update recents when recents file exists (or is being initialized) and catalog foods were logged
  const loggedFoodIds = resolvedEntries
    .map((r) => r.entry!.foodId)
    .filter((id): id is string => !!id);
  const shouldWriteRecents =
    (loggedFoodIds.length > 0 && ((recentsMissing && options.createMissingStarter) || (Number.isInteger(revisions.recents) && (revisions.recents ?? 0) >= 1))) ||
    (recentsMissing && options.createMissingStarter);
  if (shouldWriteRecents) {
    for (const foodId of loggedFoodIds) {
      const food = foods.find((f) => f.id === foodId);
      const existing = recentsDb.rows.find((r) => {
        const rel = r.values['food'];
        return Array.isArray(rel) ? rel[0] === foodId : rel === foodId;
      });
      if (existing) {
        existing.updated = now;
        existing.values['lastUsed'] = now;
        existing.values['count'] = Number(existing.values['count'] ?? 0) + 1;
      } else {
        recentsDb.rows.push({
          id: `rec-${foodId}`,
          created: now,
          updated: now,
          values: {
            name: food?.name ?? foodId,
            food: [foodId],
            lastUsed: now,
            count: 1,
          },
        });
      }
    }
    operations.push(
      recentsMissing
        ? {
            kind: 'create',
            path: FITNESS_FILES.recents,
            text: serializeDatabase(recentsDb),
          }
        : {
            kind: 'update',
            path: FITNESS_FILES.recents,
            text: serializeDatabase(recentsDb),
            expectedRevision: revisions.recents,
          },
    );
  }

  return {
    status: 'logged' as const,
    wrote: true,
    date,
    entries: resolvedEntries.map((r) => {
      const e = r.entry!;
      return {
        id: e.id,
        label: e.label,
        meal: e.meal,
        mealUnspecified: e.mealUnspecified,
        quantity: e.quantity,
        unit: e.unit,
        grams: e.grams,
        calories: e.calories,
        protein: e.protein,
        carbs: e.carbs,
        fat: e.fat,
        estimate: e.estimate,
      };
    }),
    operations,
  };
}

function readDiaryRow(r: DbRow): DiaryRow {
  const rel = r.values['food'];
  const foodId = Array.isArray(rel) && rel.length > 0 ? String(rel[0]) : typeof rel === 'string' && rel ? rel : null;
  const mealRaw = String(r.values['meal'] ?? 'snacks').toLowerCase();
  const meal: FpMeal = FP_MEALS.includes(mealRaw as FpMeal) ? (mealRaw as FpMeal) : 'snacks';
  return {
    id: r.id,
    date: String(r.values['date'] ?? ''),
    meal,
    mealUnspecified: Boolean(r.values['mealUnspecified']),
    foodId,
    label: String(r.values['label'] ?? ''),
    quantity: Number(r.values['quantity'] ?? 0),
    unit: String(r.values['unit'] ?? 'g'),
    grams: Number(r.values['grams'] ?? 0),
    calories: Number(r.values['calories'] ?? 0),
    protein: Number(r.values['protein'] ?? 0),
    carbs: Number(r.values['carbs'] ?? 0),
    fat: Number(r.values['fat'] ?? 0),
    source: String(r.values['source'] ?? 'mindspace'),
    estimate: Boolean(r.values['estimate']),
    note: String(r.values['note'] ?? ''),
  };
}

export function getDaySummary(files: FitnessFilesInput, dateInput?: string) {
  const date = diaryDate(dateInput || localDiaryDate());
  const diaryDb = readDb(files.diary, 'Diary');
  const goalsDb = readDb(files.goals, 'Goals');
  const waterDb = readDb(files.water, 'Water');
  const weightDb = readDb(files.weight, 'Weight');
  const exerciseDb = readDb(files.exercise, 'Exercise');
  const recentsDb = readDb(files.recents, 'Recents');
  const favoritesDb = readDb(files.favorites, 'Favorites');
  const { foods, servings } = parseFoods(files.foods, files.servings);

  const entries = diaryDb.rows.map(readDiaryRow).filter((r) => r.date === date);
  const totals: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of entries) {
    totals.calories += e.calories;
    totals.protein += e.protein;
    totals.carbs += e.carbs;
    totals.fat += e.fat;
  }
  totals.calories = round0(totals.calories);
  totals.protein = round1(totals.protein);
  totals.carbs = round1(totals.carbs);
  totals.fat = round1(totals.fat);

  const meals: Record<FpMeal, DiaryRow[]> = {
    breakfast: [],
    lunch: [],
    dinner: [],
    snacks: [],
  };
  const mealCalories: Record<FpMeal, number> = {
    breakfast: 0,
    lunch: 0,
    dinner: 0,
    snacks: 0,
  };
  for (const e of entries) {
    meals[e.meal].push(e);
    mealCalories[e.meal] = round0(mealCalories[e.meal] + e.calories);
  }

  const goalCandidates = goalsDb.rows
    .filter((r) => typeof r.values['date'] === 'string' && String(r.values['date']) <= date)
    .sort((a, b) => String(b.values['date']).localeCompare(String(a.values['date'])));

  let goal: Nutrients | null = null;
  if (goalCandidates[0]) {
    goal = {
      calories: Number(goalCandidates[0].values['calories'] ?? 0),
      protein: Number(goalCandidates[0].values['protein'] ?? 0),
      carbs: Number(goalCandidates[0].values['carbs'] ?? 0),
      fat: Number(goalCandidates[0].values['fat'] ?? 0),
    };
  }

  // Exercise calories are tracked separately and do not increase remaining food budget.
  const remaining = goal ? round0(goal.calories - totals.calories) : null;

  const waterRows: WaterRow[] = waterDb.rows
    .filter((r) => String(r.values['date'] ?? '') === date)
    .map((r) => ({ id: r.id, date, ml: Number(r.values['ml'] ?? 0) }));
  const waterMl = round0(waterRows.reduce((sum, r) => sum + r.ml, 0));

  const weightRow = weightDb.rows.find((r) => String(r.values['date'] ?? '') === date);
  const weightKg = weightRow ? Number(weightRow.values['kg'] ?? 0) : null;

  const exerciseRows: ExerciseRow[] = exerciseDb.rows
    .filter((r) => String(r.values['date'] ?? '') === date)
    .map((r) => ({
      id: r.id,
      date,
      name: String(r.values['name'] ?? ''),
      minutes: Number(r.values['minutes'] ?? 0),
      calories: r.values['calories'] === null || r.values['calories'] === undefined ? null : Number(r.values['calories']),
    }));
  const exerciseCalories = round0(exerciseRows.reduce((sum, r) => sum + (r.calories ?? 0), 0));

  const favoriteFoodIds = favoritesDb.rows
    .map((r) => {
      const rel = r.values['food'];
      return Array.isArray(rel) ? String(rel[0] ?? '') : typeof rel === 'string' ? rel : '';
    })
    .filter(Boolean);

  const recentFoodIds = [...recentsDb.rows]
    .sort((a, b) => String(b.values['lastUsed'] ?? '').localeCompare(String(a.values['lastUsed'] ?? '')))
    .map((r) => {
      const rel = r.values['food'];
      return Array.isArray(rel) ? String(rel[0] ?? '') : typeof rel === 'string' ? rel : '';
    })
    .filter(Boolean);

  return {
    date,
    entries,
    meals,
    mealCalories,
    totals,
    goal,
    remaining,
    waterMl,
    waterGoalMl: 2000,
    weightKg,
    exercise: exerciseRows,
    exerciseCalories,
    recentFoodIds,
    favoriteFoodIds,
    catalogCount: foods.length,
    servingsCount: servings.length,
  };
}

export function prepareUpdateDiaryEntry(
  files: FitnessFilesInput,
  revision: number,
  patch: {
    id: string;
    meal?: string;
    quantity?: number;
    unit?: string;
    food_id?: string;
    note?: string;
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
  },
  now: string,
  options: { allowCustomServingLabel?: boolean } = {},
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current diary revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const diaryDb = readDb(files.diary, 'Diary');
  const existing = diaryDb.rows.find((r) => r.id === patch.id);
  if (!existing) throw Error('Diary entry not found.');

  const current = readDiaryRow(existing);
  const { foods, servings } = parseFoods(files.foods, files.servings);

  let meal = current.meal;
  let mealUnspecified = current.mealUnspecified;
  if (patch.meal !== undefined) {
    const normalized = normalizeMeal(patch.meal);
    meal = normalized.meal;
    mealUnspecified = normalized.mealUnspecified;
  }

  let foodId = current.foodId;
  let label = current.label;
  let source = current.source;
  let estimate = current.estimate;
  let quantity = patch.quantity !== undefined ? posNum(patch.quantity, 'Quantity', 10000) : current.quantity;
  let unit = patch.unit !== undefined ? patch.unit : current.unit;
  let grams = current.grams;
  let calories = current.calories;
  let protein = current.protein;
  let carbs = current.carbs;
  let fat = current.fat;

  if (patch.food_id !== undefined) {
    const food = foods.find((f) => f.id === patch.food_id);
    if (!food) throw Error(`Unknown food_id "${patch.food_id}".`);
    foodId = food.id;
    label = food.name;
    source = food.source;
    estimate = false;
  }

  const activeFood = foodId ? foods.find((f) => f.id === foodId) ?? null : null;
  if (activeFood && (patch.food_id !== undefined || patch.quantity !== undefined || patch.unit !== undefined)) {
    const resolved = resolveUnitGrams(
      activeFood,
      servings,
      quantity,
      unit,
      !!options.allowCustomServingLabel,
    );
    unit = resolved.unit;
    grams = resolved.grams;
    const scale = grams / 100;
    calories = round0(activeFood.calories * scale);
    protein = round1(activeFood.protein * scale);
    carbs = round1(activeFood.carbs * scale);
    fat = round1(activeFood.fat * scale);
  } else if (estimate) {
    const hasExplicitNutrients =
      patch.calories !== undefined ||
      patch.protein !== undefined ||
      patch.carbs !== undefined ||
      patch.fat !== undefined;
    if (hasExplicitNutrients) {
      if (patch.calories !== undefined) calories = round0(num(patch.calories, 'Calories', 10000));
      if (patch.protein !== undefined) protein = round1(num(patch.protein, 'Protein', 1000));
      if (patch.carbs !== undefined) carbs = round1(num(patch.carbs, 'Carbs', 1000));
      if (patch.fat !== undefined) fat = round1(num(patch.fat, 'Fat', 1000));
    } else if (patch.quantity !== undefined && current.quantity > 0) {
      const ratio = quantity / current.quantity;
      grams = round1(current.grams * ratio);
      calories = round0(current.calories * ratio);
      protein = round1(current.protein * ratio);
      carbs = round1(current.carbs * ratio);
      fat = round1(current.fat * ratio);
    }
  } else if (patch.quantity !== undefined && current.quantity > 0) {
    const ratio = quantity / current.quantity;
    grams = round1(current.grams * ratio);
    calories = round0(current.calories * ratio);
    protein = round1(current.protein * ratio);
    carbs = round1(current.carbs * ratio);
    fat = round1(current.fat * ratio);
  }

  const note = patch.note !== undefined ? patch.note.trim() : current.note;

  existing.updated = now;
  existing.values = {
    label,
    date: current.date,
    meal,
    mealUnspecified,
    food: foodId ? [foodId] : [],
    quantity,
    unit,
    grams,
    calories,
    protein,
    carbs,
    fat,
    source,
    estimate,
    note,
  };

  return {
    kind: 'update',
    path: FITNESS_FILES.diary,
    text: serializeDatabase(diaryDb),
    expectedRevision: revision,
  };
}

export function prepareDeleteDiaryEntry(
  files: FitnessFilesInput,
  revision: number,
  id: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current diary revision is required.');
  const diaryDb = readDb(files.diary, 'Diary');
  if (!diaryDb.rows.some((r) => r.id === id)) throw Error('Diary entry not found.');
  diaryDb.rows = diaryDb.rows.filter((r) => r.id !== id);
  return {
    kind: 'update',
    path: FITNESS_FILES.diary,
    text: serializeDatabase(diaryDb),
    expectedRevision: revision,
  };
}

export function prepareSetGoals(
  files: FitnessFilesInput,
  revision: number,
  input: { date: string; calories: number; protein: number; carbs: number; fat: number },
  now: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current goals revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const date = diaryDate(input.date);
  const calories = round0(posNum(input.calories, 'Calories target', 10000));
  const protein = round1(num(input.protein, 'Protein target', 1000));
  const carbs = round1(num(input.carbs, 'Carbs target', 1000));
  const fat = round1(num(input.fat, 'Fat target', 1000));

  const goalsDb = readDb(files.goals, 'Goals');
  const existing = goalsDb.rows.find((r) => r.values['date'] === date);
  const row: DbRow = {
    id: existing?.id ?? `goal-${date}`,
    created: existing?.created ?? now,
    updated: now,
    values: { name: 'Daily targets', date, calories, protein, carbs, fat },
  };
  goalsDb.rows = existing
    ? goalsDb.rows.map((r) => (r.id === existing.id ? row : r))
    : [...goalsDb.rows, row];

  return {
    kind: 'update',
    path: FITNESS_FILES.goals,
    text: serializeDatabase(goalsDb),
    expectedRevision: revision,
  };
}

export function prepareLogWeight(
  files: FitnessFilesInput,
  revision: number,
  input: { date: string; kg: number },
  now: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current weight revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const date = diaryDate(input.date);
  const kg = round1(posNum(input.kg, 'Weight (kg)', 500));

  const weightDb = readDb(files.weight, 'Weight');
  const existing = weightDb.rows.find((r) => r.values['date'] === date);
  const row: DbRow = {
    id: existing?.id ?? `wt-${date}`,
    created: existing?.created ?? now,
    updated: now,
    values: { name: `${kg} kg`, date, kg },
  };
  weightDb.rows = existing
    ? weightDb.rows.map((r) => (r.id === existing.id ? row : r))
    : [...weightDb.rows, row];

  return {
    kind: 'update',
    path: FITNESS_FILES.weight,
    text: serializeDatabase(weightDb),
    expectedRevision: revision,
  };
}

export function prepareLogWater(
  files: FitnessFilesInput,
  revision: number,
  input: { date: string; ml: number },
  now: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current water revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const date = diaryDate(input.date);
  const ml = round0(posNum(input.ml, 'Water (ml)', 10000));

  const waterDb = readDb(files.water, 'Water');
  const existingIds = new Set(waterDb.rows.map((r) => r.id));
  const id = nextId('w', now, waterDb.rows.length, existingIds);
  waterDb.rows = [
    ...waterDb.rows,
    {
      id,
      created: now,
      updated: now,
      values: { name: `+${ml} ml`, date, ml },
    },
  ];
  return {
    kind: 'update',
    path: FITNESS_FILES.water,
    text: serializeDatabase(waterDb),
    expectedRevision: revision,
  };
}

export function prepareLogExercise(
  files: FitnessFilesInput,
  revision: number,
  input: { date: string; name: string; minutes: number; calories?: number | null },
  now: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current exercise revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const date = diaryDate(input.date);
  const name = (input.name ?? '').trim();
  if (!name || name.length > 120) throw Error('Activity name is required (up to 120 characters).');
  const minutes = round0(posNum(input.minutes, 'Minutes', 1440));
  const calories =
    input.calories === null || input.calories === undefined
      ? null
      : round0(num(input.calories, 'Exercise calories', 10000));

  const db = readDb(files.exercise, 'Exercise');
  const existingIds = new Set(db.rows.map((r) => r.id));
  const id = nextId('ex', now, db.rows.length, existingIds);
  db.rows = [
    ...db.rows,
    {
      id,
      created: now,
      updated: now,
      values: { name, date, minutes, calories },
    },
  ];
  return {
    kind: 'update',
    path: FITNESS_FILES.exercise,
    text: serializeDatabase(db),
    expectedRevision: revision,
  };
}

export function prepareCreateCustomFood(
  files: FitnessFilesInput,
  revisions: { foods: number; servings: number },
  input: {
    name: string;
    brand?: string;
    basis?: FoodBasis;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    servingLabel: string;
    servingGrams: number;
  },
  now: string,
): FitnessOperation[] {
  if (!Number.isInteger(revisions.foods) || revisions.foods < 1) throw Error('Current foods revision is required.');
  if (!Number.isInteger(revisions.servings) || revisions.servings < 1) throw Error('Current servings revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');

  const name = (input.name ?? '').trim();
  if (!name || name.length > 120) throw Error('Food name is required.');
  const servingLabel = (input.servingLabel ?? '').trim();
  if (!servingLabel || servingLabel.length > 40) throw Error('Serving label is required.');
  const servingGrams = posNum(input.servingGrams, 'Serving weight', 5000);
  const basis: FoodBasis = input.basis === 'per_100_ml' ? 'per_100_ml' : 'per_100_g';

  const foodsDb = readDb(files.foods, 'Foods');
  const servingsDb = readDb(files.servings, 'Servings');
  const foodIds = new Set(foodsDb.rows.map((r) => r.id));
  const servingIds = new Set(servingsDb.rows.map((r) => r.id));
  const foodId = nextId('custom', now, foodsDb.rows.length, foodIds);
  const servingId = nextId('srv-custom', now, servingsDb.rows.length, servingIds);

  foodsDb.rows = [
    ...foodsDb.rows,
    {
      id: foodId,
      created: now,
      updated: now,
      values: {
        name,
        brand: (input.brand ?? '').trim(),
        source: 'custom',
        sourceId: foodId,
        verified: false,
        basis,
        calories: round0(num(input.calories, 'Calories per 100', 1000)),
        protein: round1(num(input.protein, 'Protein per 100', 100)),
        carbs: round1(num(input.carbs, 'Carbs per 100', 100)),
        fat: round1(num(input.fat, 'Fat per 100', 100)),
        aliases: '',
      },
    },
  ];
  servingsDb.rows = [
    ...servingsDb.rows,
    {
      id: servingId,
      created: now,
      updated: now,
      values: {
        title: `${name} — ${servingLabel}`,
        food: [foodId],
        label: servingLabel,
        grams: round1(servingGrams),
      },
    },
  ];

  return [
    { kind: 'update', path: FITNESS_FILES.foods, text: serializeDatabase(foodsDb), expectedRevision: revisions.foods },
    { kind: 'update', path: FITNESS_FILES.servings, text: serializeDatabase(servingsDb), expectedRevision: revisions.servings },
  ];
}

export function prepareToggleFavorite(
  files: FitnessFilesInput,
  revision: number,
  foodId: string,
  now: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current favorites revision is required.');
  const { foods } = parseFoods(files.foods, files.servings);
  const food = foods.find((f) => f.id === foodId);
  if (!food) throw Error('Food not found.');

  const favDb = readDb(files.favorites, 'Favorites');
  const existing = favDb.rows.find((r) => {
    const rel = r.values['food'];
    return Array.isArray(rel) ? rel[0] === foodId : rel === foodId;
  });

  if (existing) {
    favDb.rows = favDb.rows.filter((r) => r.id !== existing.id);
  } else {
    favDb.rows = [
      ...favDb.rows,
      {
        id: `fav-${foodId}`,
        created: now,
        updated: now,
        values: { name: food.name, food: [foodId] },
      },
    ];
  }
  return {
    kind: 'update',
    path: FITNESS_FILES.favorites,
    text: serializeDatabase(favDb),
    expectedRevision: revision,
  };
}

export function prepareCopyYesterday(
  files: FitnessFilesInput,
  revision: number,
  targetDate: string,
  now: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current diary revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const today = diaryDate(targetDate);
  const yesterday = shiftDiaryDate(today, -1);
  const diaryDb = readDb(files.diary, 'Diary');
  const sourceRows = diaryDb.rows.filter((r) => r.values['date'] === yesterday);
  if (sourceRows.length === 0) throw Error(`Nothing logged on ${yesterday} to copy.`);

  const existingIds = new Set(diaryDb.rows.map((r) => r.id));
  const copied = sourceRows.map((r, i) => ({
    id: nextId('copy', now, i, existingIds),
    created: now,
    updated: now,
    values: { ...r.values, date: today },
  }));
  diaryDb.rows = [...diaryDb.rows, ...copied];

  return {
    kind: 'update',
    path: FITNESS_FILES.diary,
    text: serializeDatabase(diaryDb),
    expectedRevision: revision,
  };
}

export function getProgressSummary(
  files: FitnessFilesInput,
  range: '1W' | '1M' | '3M' | '1Y' = '1M',
  endDateInput?: string,
) {
  const endDate = diaryDate(endDateInput || localDiaryDate());
  const daysBack = range === '1W' ? 7 : range === '1M' ? 30 : range === '3M' ? 90 : 365;
  const startDate = shiftDiaryDate(endDate, -(daysBack - 1));

  const weightDb = readDb(files.weight, 'Weight');
  const diaryDb = readDb(files.diary, 'Diary');
  const goalsDb = readDb(files.goals, 'Goals');

  const weights: WeightRow[] = weightDb.rows
    .map((r) => ({
      id: r.id,
      date: String(r.values['date'] ?? ''),
      kg: Number(r.values['kg'] ?? 0),
    }))
    .filter((w) => w.date >= startDate && w.date <= endDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const latestWeight = weights.length ? weights[weights.length - 1] : null;
  const weightDelta =
    weights.length >= 2 ? round1(weights[weights.length - 1]!.kg - weights[0]!.kg) : null;

  const calByDate = new Map<string, number>();
  for (const r of diaryDb.rows) {
    const d = String(r.values['date'] ?? '');
    if (d >= startDate && d <= endDate) {
      calByDate.set(d, round0((calByDate.get(d) ?? 0) + Number(r.values['calories'] ?? 0)));
    }
  }

  const weeklyDays: { date: string; calories: number }[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = shiftDiaryDate(endDate, -offset);
    weeklyDays.push({ date: d, calories: calByDate.get(d) ?? 0 });
  }

  const goalCandidates = goalsDb.rows
    .filter((r) => typeof r.values['date'] === 'string' && String(r.values['date']) <= endDate)
    .sort((a, b) => String(b.values['date']).localeCompare(String(a.values['date'])));

  const currentGoal: Nutrients | null = goalCandidates[0]
    ? {
        calories: Number(goalCandidates[0].values['calories'] ?? 0),
        protein: Number(goalCandidates[0].values['protein'] ?? 0),
        carbs: Number(goalCandidates[0].values['carbs'] ?? 0),
        fat: Number(goalCandidates[0].values['fat'] ?? 0),
      }
    : null;

  return {
    range,
    startDate,
    endDate,
    weights,
    latestWeight,
    weightDelta,
    weeklyDays,
    currentGoal,
  };
}

export interface RecipeItemSpec {
  id: string;
  recipeId: string;
  foodId: string;
  quantity: number;
  unit: string;
}

export interface RecipeSpec {
  id: string;
  name: string;
  servings: number;
  items: RecipeItemSpec[];
}

export function parseRecipes(files: FitnessFilesInput): RecipeSpec[] {
  const recipesDb = readDb(files.recipes, 'Recipes');
  const itemsDb = readDb(files.recipeItems, 'Recipe items');
  const byRecipe = new Map<string, RecipeItemSpec[]>();

  for (const r of itemsDb.rows) {
    const recRel = r.values['recipe'];
    const foodRel = r.values['food'];
    const recipeId = Array.isArray(recRel) ? String(recRel[0] ?? '') : typeof recRel === 'string' ? recRel : '';
    const foodId = Array.isArray(foodRel) ? String(foodRel[0] ?? '') : typeof foodRel === 'string' ? foodRel : '';
    if (!recipeId || !foodId) continue;
    const list = byRecipe.get(recipeId) ?? [];
    list.push({
      id: r.id,
      recipeId,
      foodId,
      quantity: Number(r.values['quantity'] ?? 1),
      unit: String(r.values['unit'] ?? 'g'),
    });
    byRecipe.set(recipeId, list);
  }

  return recipesDb.rows.map((r) => ({
    id: r.id,
    name: String(r.values['name'] ?? ''),
    servings: Math.max(1, Number(r.values['servings'] ?? 1)),
    items: byRecipe.get(r.id) ?? [],
  }));
}

export function prepareCreateRecipe(
  files: FitnessFilesInput,
  revisions: { recipes: number; recipeItems: number },
  input: {
    name: string;
    servings?: number;
    items: { food_id: string; quantity: number; unit: string }[];
  },
  now: string,
): FitnessOperation[] {
  if (!Number.isInteger(revisions.recipes) || revisions.recipes < 1) throw Error('Current recipes revision is required.');
  if (!Number.isInteger(revisions.recipeItems) || revisions.recipeItems < 1) throw Error('Current recipe items revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  const name = (input.name ?? '').trim();
  if (!name || name.length > 120) throw Error('Recipe name is required.');
  if (!Array.isArray(input.items) || input.items.length === 0) throw Error('Add at least one ingredient.');

  const servingsCount = input.servings ? posNum(input.servings, 'Servings', 100) : 1;
  const { foods } = parseFoods(files.foods, files.servings);
  const recipesDb = readDb(files.recipes, 'Recipes');
  const itemsDb = readDb(files.recipeItems, 'Recipe items');
  const recipeIds = new Set(recipesDb.rows.map((r) => r.id));
  const itemIds = new Set(itemsDb.rows.map((r) => r.id));
  const recipeId = nextId('recp', now, recipesDb.rows.length, recipeIds);

  recipesDb.rows = [
    ...recipesDb.rows,
    {
      id: recipeId,
      created: now,
      updated: now,
      values: { name, servings: servingsCount },
    },
  ];

  const newItems: DbRow[] = input.items.map((it, idx) => {
    const food = foods.find((f) => f.id === it.food_id);
    if (!food) throw Error(`Unknown ingredient food "${it.food_id}".`);
    const qty = posNum(it.quantity, 'Ingredient quantity', 10000);
    return {
      id: nextId('rcpi', now, itemsDb.rows.length + idx, itemIds),
      created: now,
      updated: now,
      values: {
        name: `${food.name} (${qty} ${it.unit})`,
        recipe: [recipeId],
        food: [food.id],
        quantity: qty,
        unit: it.unit,
      },
    };
  });

  itemsDb.rows = [...itemsDb.rows, ...newItems];

  return [
    { kind: 'update', path: FITNESS_FILES.recipes, text: serializeDatabase(recipesDb), expectedRevision: revisions.recipes },
    { kind: 'update', path: FITNESS_FILES.recipeItems, text: serializeDatabase(itemsDb), expectedRevision: revisions.recipeItems },
  ];
}

export function prepareLogRecipe(
  files: FitnessFilesInput,
  revisions: FitnessRevisions,
  input: { recipeId: string; date: string; meal: FpMeal; servingsMultiplier?: number },
  now: string,
) {
  const recipes = parseRecipes(files);
  const recipe = recipes.find((r) => r.id === input.recipeId);
  if (!recipe) throw Error('Recipe not found.');
  if (recipe.items.length === 0) throw Error('Recipe has no ingredients.');
  const mult = (input.servingsMultiplier ?? 1) / recipe.servings;

  return resolveAndPrepareLogFood(
    files,
    revisions,
    {
      date: input.date,
      items: recipe.items.map((item) => ({
        food_id: item.foodId,
        quantity: round1(Math.max(0.01, item.quantity * mult)),
        unit: item.unit,
        meal: input.meal,
        note: `From recipe: ${recipe.name}`,
      })),
    },
    now,
    { allowCustomServingLabel: true },
  );
}

export function prepareDeleteExercise(
  files: FitnessFilesInput,
  revision: number,
  id: string,
): FitnessOperation {
  if (!Number.isInteger(revision) || revision < 1) throw Error('Current exercise revision is required.');
  const db = readDb(files.exercise, 'Exercise');
  if (!db.rows.some((r) => r.id === id)) throw Error('Exercise entry not found.');
  db.rows = db.rows.filter((r) => r.id !== id);
  return {
    kind: 'update',
    path: FITNESS_FILES.exercise,
    text: serializeDatabase(db),
    expectedRevision: revision,
  };
}

export function prepareCacheExternalFood(
  files: FitnessFilesInput,
  revisions: { foods: number; servings: number },
  input: {
    name: string;
    brand?: string;
    source: 'usda' | 'off';
    sourceId: string;
    incomplete?: boolean;
    basis?: FoodBasis;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    servingLabel?: string | null;
    servingGrams?: number | null;
  },
  now: string,
): { foodId: string; operations: FitnessOperation[] } {
  if (!Number.isInteger(revisions.foods) || revisions.foods < 1) throw Error('Current foods revision is required.');
  if (!Number.isInteger(revisions.servings) || revisions.servings < 1) throw Error('Current servings revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');

  const foodsDb = readDb(files.foods, 'Foods');
  const existing = foodsDb.rows.find(
    (r) => r.values['source'] === input.source && r.values['sourceId'] === input.sourceId,
  );
  if (existing) {
    return { foodId: existing.id, operations: [] };
  }

  const servingsDb = readDb(files.servings, 'Servings');
  const foodIds = new Set(foodsDb.rows.map((r) => r.id));
  const servingIds = new Set(servingsDb.rows.map((r) => r.id));
  const foodId = nextId(input.source, now, foodsDb.rows.length, foodIds);
  const basis: FoodBasis = input.basis === 'per_100_ml' ? 'per_100_ml' : 'per_100_g';
  const name = input.name.trim().slice(0, 120) || 'Imported food';

  foodsDb.rows = [
    ...foodsDb.rows,
    {
      id: foodId,
      created: now,
      updated: now,
      values: {
        name,
        brand: (input.brand ?? '').trim().slice(0, 80),
        source: input.source,
        sourceId: input.sourceId,
        verified: false,
        incomplete: Boolean(input.incomplete),
        basis,
        calories: round0(num(input.calories, 'Calories per 100', 1000)),
        protein: round1(num(input.protein, 'Protein per 100', 100)),
        carbs: round1(num(input.carbs, 'Carbs per 100', 100)),
        fat: round1(num(input.fat, 'Fat per 100', 100)),
        aliases: '',
      },
    },
  ];

  const baseLabel = basis === 'per_100_ml' ? '100 ml' : '100 g';
  const servingRows: DbRow[] = [
    {
      id: nextId(`srv-${input.source}`, now, servingsDb.rows.length, servingIds),
      created: now,
      updated: now,
      values: { title: `${name} — ${baseLabel}`, food: [foodId], label: baseLabel, grams: 100 },
    },
  ];

  if (input.servingLabel && input.servingGrams && input.servingGrams > 0) {
    servingRows.push({
      id: nextId(`srv-${input.source}`, now, servingsDb.rows.length + 1, servingIds),
      created: now,
      updated: now,
      values: {
        title: `${name} — ${input.servingLabel}`,
        food: [foodId],
        label: input.servingLabel.trim().slice(0, 40),
        grams: round1(input.servingGrams),
      },
    });
  }

  servingsDb.rows = [...servingsDb.rows, ...servingRows];

  return {
    foodId,
    operations: [
      { kind: 'update', path: FITNESS_FILES.foods, text: serializeDatabase(foodsDb), expectedRevision: revisions.foods },
      { kind: 'update', path: FITNESS_FILES.servings, text: serializeDatabase(servingsDb), expectedRevision: revisions.servings },
    ],
  };
}

export interface ExternalFoodImportItem {
  name: string;
  brand?: string;
  source: 'usda' | 'off';
  sourceId: string;
  incomplete?: boolean;
  basis?: FoodBasis;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  aliases?: string;
  servingLabel?: string | null;
  servingGrams?: number | null;
}

/**
 * Batch form of prepareCacheExternalFood for MCP imports (e.g. the prepared
 * USDA / Open Food Facts starter dataset). Every row is validated before any
 * write is returned, rows already present by (source, sourceId) are reported
 * as existing instead of duplicated, and duplicates inside one batch collapse
 * to the first row. New rows keep their real source identity: the USDA FDC id
 * or the Open Food Facts barcode in sourceId.
 */
export function prepareCacheExternalFoods(
  files: FitnessFilesInput,
  revisions: { foods: number; servings: number },
  inputs: ExternalFoodImportItem[],
  now: string,
): {
  status: 'imported';
  created: number;
  existing: number;
  results: { source: 'usda' | 'off'; sourceId: string; foodId: string; status: 'created' | 'existing' }[];
  operations: FitnessOperation[];
} {
  if (!Number.isInteger(revisions.foods) || revisions.foods < 1) throw Error('Current foods revision is required.');
  if (!Number.isInteger(revisions.servings) || revisions.servings < 1) throw Error('Current servings revision is required.');
  if (!Number.isFinite(Date.parse(now))) throw Error('Invalid write timestamp.');
  if (!Array.isArray(inputs) || inputs.length === 0) throw Error('At least one food to import is required.');
  if (inputs.length > 200) throw Error('Import at most 200 foods per call.');

  const prepared = inputs.map((input, index) => {
    const label = `Food ${index + 1}`;
    if (input.source !== 'usda' && input.source !== 'off') {
      throw Error(`${label}: source must be "usda" or "off".`);
    }
    const sourceId = String(input.sourceId ?? '').trim();
    if (!sourceId || sourceId.length > 64) throw Error(`${label}: sourceId is required.`);
    const name = String(input.name ?? '').trim().slice(0, 120);
    if (!name) throw Error(`${label}: name is required.`);
    const basis: FoodBasis = input.basis === 'per_100_ml' ? 'per_100_ml' : 'per_100_g';
    const baseLabel = basis === 'per_100_ml' ? '100 ml' : '100 g';
    const servingLabel = String(input.servingLabel ?? '').trim().slice(0, 40);
    const servingGrams = Number(input.servingGrams ?? 0);
    const extraServing =
      servingLabel && Number.isFinite(servingGrams) && servingGrams > 0 && servingGrams !== 100
        ? { label: servingLabel, grams: round1(servingGrams) }
        : servingLabel && servingLabel !== baseLabel && Number.isFinite(servingGrams) && servingGrams === 100
          ? { label: servingLabel, grams: 100 }
          : null;
    return {
      name,
      brand: String(input.brand ?? '').trim().slice(0, 80),
      source: input.source,
      sourceId,
      incomplete: Boolean(input.incomplete),
      basis,
      baseLabel,
      calories: round0(num(input.calories, `${label} calories per 100`, 1000)),
      protein: round1(num(input.protein, `${label} protein per 100`, 100)),
      carbs: round1(num(input.carbs, `${label} carbs per 100`, 100)),
      fat: round1(num(input.fat, `${label} fat per 100`, 100)),
      aliases: String(input.aliases ?? '').trim().slice(0, 500),
      extraServing,
    };
  });

  const foodsDb = readDb(files.foods, 'Foods');
  const servingsDb = readDb(files.servings, 'Servings');
  const bySourceId = new Map<string, string>(
    foodsDb.rows.map((r) => [`${String(r.values['source'] ?? '')}\n${String(r.values['sourceId'] ?? '')}`, r.id]),
  );
  const foodIds = new Set(foodsDb.rows.map((r) => r.id));
  const servingIds = new Set(servingsDb.rows.map((r) => r.id));

  const results: { source: 'usda' | 'off'; sourceId: string; foodId: string; status: 'created' | 'existing' }[] = [];
  const newFoods: DbRow[] = [];
  const newServings: DbRow[] = [];
  let created = 0;
  let existing = 0;

  for (const item of prepared) {
    const key = `${item.source}\n${item.sourceId}`;
    const existingId = bySourceId.get(key);
    if (existingId) {
      results.push({ source: item.source, sourceId: item.sourceId, foodId: existingId, status: 'existing' });
      existing += 1;
      continue;
    }
    const foodId = nextId(item.source, now, foodsDb.rows.length + newFoods.length, foodIds);
    bySourceId.set(key, foodId);
    newFoods.push({
      id: foodId,
      created: now,
      updated: now,
      values: {
        name: item.name,
        brand: item.brand,
        source: item.source,
        sourceId: item.sourceId,
        verified: false,
        incomplete: item.incomplete,
        basis: item.basis,
        calories: item.calories,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat,
        aliases: item.aliases,
      },
    });
    newServings.push({
      id: nextId(`srv-${item.source}`, now, servingsDb.rows.length + newServings.length, servingIds),
      created: now,
      updated: now,
      values: { title: `${item.name} — ${item.baseLabel}`, food: [foodId], label: item.baseLabel, grams: 100 },
    });
    if (item.extraServing) {
      newServings.push({
        id: nextId(`srv-${item.source}`, now, servingsDb.rows.length + newServings.length, servingIds),
        created: now,
        updated: now,
        values: {
          title: `${item.name} — ${item.extraServing.label}`,
          food: [foodId],
          label: item.extraServing.label,
          grams: item.extraServing.grams,
        },
      });
    }
    results.push({ source: item.source, sourceId: item.sourceId, foodId, status: 'created' });
    created += 1;
  }

  if (newFoods.length === 0) {
    return { status: 'imported', created: 0, existing, results, operations: [] };
  }

  foodsDb.rows = [...foodsDb.rows, ...newFoods];
  servingsDb.rows = [...servingsDb.rows, ...newServings];
  return {
    status: 'imported',
    created,
    existing,
    results,
    operations: [
      { kind: 'update', path: FITNESS_FILES.foods, text: serializeDatabase(foodsDb), expectedRevision: revisions.foods },
      { kind: 'update', path: FITNESS_FILES.servings, text: serializeDatabase(servingsDb), expectedRevision: revisions.servings },
    ],
  };
}
