import { describe, expect, it } from 'vitest';
import {
  FITNESS_FILES,
  fitnessPalStarter,
  getDaySummary,
  getProgressSummary,
  prepareCacheExternalFood,
  prepareCacheExternalFoods,
  prepareCopyYesterday,
  prepareCreateCustomFood,
  prepareCreateRecipe,
  prepareDeleteDiaryEntry,
  prepareDeleteExercise,
  prepareLogExercise,
  prepareLogRecipe,
  prepareLogWater,
  prepareLogWeight,
  prepareSetGoals,
  prepareUpdateDiaryEntry,
  resolveAndPrepareLogFood,
  searchFoods,
} from './fitness-pal';

const NOW = '2026-12-07T12:30:00.000Z';

function makeFiles() {
  const starter = fitnessPalStarter([]);
  const map = Object.fromEntries(starter.operations.map((o) => [o.path, o.text]));
  return {
    foods: map[FITNESS_FILES.foods],
    servings: map[FITNESS_FILES.servings],
    diary: map[FITNESS_FILES.diary],
    goals: map[FITNESS_FILES.goals],
    weight: map[FITNESS_FILES.weight],
    water: map[FITNESS_FILES.water],
    exercise: map[FITNESS_FILES.exercise],
    recipes: map[FITNESS_FILES.recipes],
    recipeItems: map[FITNESS_FILES.recipeItems],
    recents: map[FITNESS_FILES.recents],
    favorites: map[FITNESS_FILES.favorites],
  };
}

describe('fitness-pal shared engine', () => {
  it('creates all 11 databases only when missing', () => {
    const first = fitnessPalStarter([]);
    expect(first.operations).toHaveLength(11);
    const second = fitnessPalStarter([FITNESS_FILES.diary, FITNESS_FILES.foods]);
    expect(second.operations).toHaveLength(9);
    expect(second.operations.some((o) => o.path === FITNESS_FILES.diary)).toBe(false);
  });

  it('logs paneer, peanut butter, and 2 rotis accurately in one atomic call', () => {
    const files = makeFiles();
    const res = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      {
        date: '2026-12-07',
        items: [
          { text: 'paneer', quantity: 100, unit: 'g', meal: 'lunch' },
          { text: 'peanut butter', quantity: 20, unit: 'g', meal: 'lunch' },
          { text: 'roti', quantity: 2, unit: 'piece', meal: 'lunch' },
        ],
      },
      NOW,
    );

    expect(res.status).toBe('logged');
    expect(res.wrote).toBe(true);
    expect(res.operations).toHaveLength(2);
    if (res.status !== 'logged') return;

    expect(res.entries[0]?.calories).toBe(265);
    expect(res.entries[1]?.calories).toBe(118);
    expect(res.entries[2]?.grams).toBe(70);
    expect(res.entries[2]?.calories).toBe(208);

    const updatedFiles = {
      ...files,
      diary: res.operations[0]!.text,
      recents: res.operations[1]!.text,
    };
    const summary = getDaySummary(updatedFiles, '2026-12-07');
    expect(summary.totals.calories).toBe(265 + 118 + 208);
    expect(summary.goal).toBeNull();
    expect(summary.remaining).toBeNull();
    expect(summary.recentFoodIds).toContain('food-paneer');
  });

  it('writes nothing when any item is ambiguous or unresolved', () => {
    const files = makeFiles();
    const res = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      {
        date: '2026-12-07',
        items: [
          { text: 'paneer', quantity: 100, unit: 'g', meal: 'lunch' },
          { text: 'protein bar', quantity: 1, unit: 'piece', meal: 'snacks' },
        ],
      },
      NOW,
    );

    expect(res.status).toBe('needs_input');
    expect(res.wrote).toBe(false);
    expect(res.operations).toHaveLength(0);
    if (res.status !== 'needs_input') return;
    expect(res.items[0]?.status).toBe('resolved');
    expect(res.items[1]?.status).toBe('ambiguous');
    if (res.items[1]?.status === 'ambiguous') {
      expect(res.items[1].candidates.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('flags omitted meal as snacks + mealUnspecified and supports estimate rows', () => {
    const files = makeFiles();
    const res = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      {
        date: '2026-12-07',
        items: [
          {
            text: 'Homemade khichdi bowl',
            quantity: 1,
            unit: 'piece',
            estimate: true,
            calories: 400,
            protein: 14,
            carbs: 62,
            fat: 10,
          },
        ],
      },
      NOW,
    );

    expect(res.status).toBe('logged');
    if (res.status !== 'logged') return;
    expect(res.entries[0]?.meal).toBe('snacks');
    expect(res.entries[0]?.mealUnspecified).toBe(true);
    expect(res.entries[0]?.estimate).toBe(true);
    expect(res.entries[0]?.calories).toBe(400);
  });

  it('rejects piece serving on foods without a piece weight', () => {
    const files = makeFiles();
    const res = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      {
        date: '2026-12-07',
        items: [{ text: 'peanut butter', quantity: 1, unit: 'piece', meal: 'snacks' }],
      },
      NOW,
    );
    expect(res.status).toBe('needs_input');
    expect(res.wrote).toBe(false);
  });

  it('tracks goals, water, weight, exercise separately from food budget, and copies yesterday', () => {
    let files = makeFiles();
    const goalOp = prepareSetGoals(files, 1, { date: '2026-12-01', calories: 2000, protein: 120, carbs: 250, fat: 60 }, NOW);
    files = { ...files, goals: goalOp.text };

    const logRes = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      { date: '2026-12-06', items: [{ text: 'paneer', quantity: 100, unit: 'g', meal: 'lunch' }] },
      NOW,
    );
    expect(logRes.status).toBe('logged');
    if (logRes.status !== 'logged') return;
    files = { ...files, diary: logRes.operations[0]!.text };

    const water1 = prepareLogWater(files, 1, { date: '2026-12-06', ml: 250 }, NOW);
    files = { ...files, water: water1.text };
    const water2 = prepareLogWater(files, 2, { date: '2026-12-06', ml: 500 }, NOW);
    files = { ...files, water: water2.text };

    const exOp = prepareLogExercise(files, 1, { date: '2026-12-06', name: 'Run', minutes: 30, calories: 220 }, NOW);
    files = { ...files, exercise: exOp.text };

    const summary = getDaySummary(files, '2026-12-06');
    expect(summary.waterMl).toBe(750);
    expect(summary.exerciseCalories).toBe(220);
    // Remaining must NOT add exercise back in!
    expect(summary.remaining).toBe(2000 - 265);

    const copyOp = prepareCopyYesterday(files, 2, '2026-12-07', NOW);
    files = { ...files, diary: copyOp.text };
    const nextSummary = getDaySummary(files, '2026-12-07');
    expect(nextSummary.entries).toHaveLength(1);
    expect(nextSummary.totals.calories).toBe(265);

    // Update & delete
    const entryId = nextSummary.entries[0]!.id;
    const updOp = prepareUpdateDiaryEntry(files, 3, { id: entryId, quantity: 200, unit: 'g' }, NOW);
    files = { ...files, diary: updOp.text };
    expect(getDaySummary(files, '2026-12-07').totals.calories).toBe(530);

    const delOp = prepareDeleteDiaryEntry(files, 4, entryId);
    files = { ...files, diary: delOp.text };
    expect(getDaySummary(files, '2026-12-07').entries).toHaveLength(0);

    // Weight & progress
    const w1 = prepareLogWeight(files, 1, { date: '2026-12-01', kg: 74.0 }, NOW);
    files = { ...files, weight: w1.text };
    const w2 = prepareLogWeight(files, 2, { date: '2026-12-07', kg: 72.4 }, NOW);
    files = { ...files, weight: w2.text };
    const prog = getProgressSummary(files, '1M', '2026-12-07');
    expect(prog.weightDelta).toBe(-1.6);
    expect(prog.latestWeight?.kg).toBe(72.4);

    // Custom food + search
    const customOps = prepareCreateCustomFood(
      files,
      { foods: 1, servings: 1 },
      { name: 'Idli', calories: 140, protein: 4, carbs: 28, fat: 0.5, servingLabel: 'piece', servingGrams: 50 },
      NOW,
    );
    files = { ...files, foods: customOps[0]!.text, servings: customOps[1]!.text };
    expect(searchFoods(files.foods, files.servings, 'Idli').results).toHaveLength(1);
  });

  it('requires all four nutrients on estimate rows and supports recipes + external caching', () => {
    let files = makeFiles();
    const badEstimate = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      {
        date: '2026-12-07',
        items: [{ text: 'Mystery stew', quantity: 1, unit: 'piece', estimate: true, calories: 300 }],
      },
      NOW,
    );
    expect(badEstimate.status).toBe('needs_input');
    expect(badEstimate.wrote).toBe(false);

    // Recipe create + expand
    const recOps = prepareCreateRecipe(
      files,
      { recipes: 1, recipeItems: 1 },
      {
        name: 'Paneer meal',
        servings: 2,
        items: [
          { food_id: 'food-paneer', quantity: 200, unit: 'g' },
          { food_id: 'food-roti', quantity: 4, unit: 'piece' },
        ],
      },
      NOW,
    );
    files = { ...files, recipes: recOps[0]!.text, recipeItems: recOps[1]!.text };
    const logRec = prepareLogRecipe(
      files,
      { diary: 1, recents: 1 },
      { recipeId: JSON.parse(files.recipes!).rows[0].id, date: '2026-12-07', meal: 'dinner', servingsMultiplier: 1 },
      NOW,
    );
    expect(logRec.status).toBe('logged');
    if (logRec.status === 'logged') {
      expect(logRec.entries).toHaveLength(2);
      expect(logRec.entries[0]?.grams).toBe(100);
      expect(logRec.entries[1]?.quantity).toBe(2);
    }

    // Cache external OFF product without duplicating
    const cached1 = prepareCacheExternalFood(
      files,
      { foods: 1, servings: 1 },
      {
        name: 'Oat milk',
        source: 'off',
        sourceId: '8901000001',
        basis: 'per_100_ml',
        calories: 45,
        protein: 1,
        carbs: 7,
        fat: 1.5,
      },
      NOW,
    );
    expect(cached1.operations).toHaveLength(2);
    files = { ...files, foods: cached1.operations[0]!.text, servings: cached1.operations[1]!.text };
    const cached2 = prepareCacheExternalFood(
      files,
      { foods: 2, servings: 2 },
      {
        name: 'Oat milk',
        source: 'off',
        sourceId: '8901000001',
        basis: 'per_100_ml',
        calories: 45,
        protein: 1,
        carbs: 7,
        fat: 1.5,
      },
      NOW,
    );
    expect(cached2.operations).toHaveLength(0);
    expect(cached2.foodId).toBe(cached1.foodId);

    // Exercise delete
    const exAdd = prepareLogExercise(files, 1, { date: '2026-12-07', name: 'Walk', minutes: 20, calories: 80 }, NOW);
    files = { ...files, exercise: exAdd.text };
    const exId = JSON.parse(files.exercise!).rows[0].id as string;
    const exDel = prepareDeleteExercise(files, 2, exId);
    expect(JSON.parse(exDel.text).rows).toHaveLength(0);
  });

  it('matches whole words only, returns choices for milk, cheese, and tea, and checks curd values', () => {
    const files = makeFiles();
    const curd = searchFoods(files.foods, files.servings, 'Plain curd').results[0]!;
    expect(curd.calories_per_100).toBe(60);
    expect(curd.protein_per_100).toBe(3.1);
    expect(curd.carbs_per_100).toBe(4.7);
    expect(curd.fat_per_100).toBe(3.3);

    // "tea" must NOT match "steamed rice" and must return tea choices instead of auto-picking
    const teaSearch = searchFoods(files.foods, files.servings, 'tea').results;
    expect(teaSearch.some((r) => r.name.toLowerCase().includes('rice'))).toBe(false);
    expect(teaSearch.length).toBeGreaterThanOrEqual(2);

    for (const query of ['milk', 'cheese', 'tea']) {
      const res = resolveAndPrepareLogFood(
        files,
        { diary: 1, recents: 1 },
        { date: '2026-12-07', items: [{ text: query, quantity: 1, unit: 'cup', meal: 'snacks' }] },
        NOW,
      );
      expect(res.status).toBe('needs_input');
      expect(res.wrote).toBe(false);
      if (res.status === 'needs_input') {
        expect(res.items[0]?.status).toBe('ambiguous');
      }
    }

    // Exact alias match still auto-picks uniquely
    const chapatiRes = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      { date: '2026-12-07', items: [{ text: 'chapati', quantity: 2, unit: 'piece', meal: 'lunch' }] },
      NOW,
    );
    expect(chapatiRes.status).toBe('logged');
  });

  it('respects full estimate nutrients even when text matches catalog words, and rescales on quantity update', () => {
    let files = makeFiles();
    const est = resolveAndPrepareLogFood(
      files,
      { diary: 1, recents: 1 },
      {
        date: '2026-12-07',
        items: [
          {
            text: 'paneer curry',
            quantity: 1,
            unit: 'cup',
            meal: 'dinner',
            estimate: true,
            calories: 320,
            protein: 16,
            carbs: 12,
            fat: 24,
          },
        ],
      },
      NOW,
    );
    expect(est.status).toBe('logged');
    if (est.status !== 'logged') return;
    expect(est.entries[0]?.estimate).toBe(true);
    expect(est.entries[0]?.calories).toBe(320);

    files = { ...files, diary: est.operations[0]!.text };
    const upd = prepareUpdateDiaryEntry(
      files,
      2,
      { id: est.entries[0]!.id, quantity: 2.5 },
      NOW,
    );
    files = { ...files, diary: upd.text };
    const summary = getDaySummary(files, '2026-12-07');
    expect(summary.entries[0]?.estimate).toBe(true);
    expect(summary.entries[0]?.calories).toBe(800);
    expect(summary.entries[0]?.protein).toBe(40);
    expect(summary.entries[0]?.carbs).toBe(30);
    expect(summary.entries[0]?.fat).toBe(60);
  });

  it('auto-creates missing Fitness starter databases on first log_food write', () => {
    const res = resolveAndPrepareLogFood(
      {},
      {},
      {
        date: '2026-12-07',
        items: [{ text: 'paneer', quantity: 100, unit: 'g', meal: 'lunch' }],
      },
      NOW,
      { createMissingStarter: true, existingPaths: [] },
    );
    expect(res.status).toBe('logged');
    expect(res.operations).toHaveLength(11);
    expect(res.operations.every((o) => o.kind === 'create')).toBe(true);
  });

  it('imports external foods in batch preserving source identity, deduping, and staying atomic', () => {
    let files = makeFiles();
    const batch = [
      {
        name: 'Idli, steamed',
        brand: '',
        source: 'usda' as const,
        sourceId: '2701234',
        calories: 128,
        protein: 3.5,
        carbs: 26,
        fat: 0.4,
        aliases: 'idli,steamed rice cake',
        servingLabel: '100 g',
        servingGrams: 100,
      },
      {
        name: 'Amul Malai Paneer',
        brand: 'Amul',
        source: 'off' as const,
        sourceId: '8906005010116',
        calories: 265,
        protein: 18,
        carbs: 3.6,
        fat: 20,
        aliases: 'amul paneer',
      },
      {
        name: 'Idli, steamed (duplicate row)',
        source: 'usda' as const,
        sourceId: '2701234',
        calories: 128,
        protein: 3.5,
        carbs: 26,
        fat: 0.4,
      },
    ];

    const first = prepareCacheExternalFoods(files, { foods: 1, servings: 1 }, batch, NOW);
    expect(first.status).toBe('imported');
    expect(first.created).toBe(2);
    expect(first.existing).toBe(1);
    expect(first.operations).toHaveLength(2);
    files = { ...files, foods: first.operations[0]!.text, servings: first.operations[1]!.text };

    const foodsDb = JSON.parse(files.foods!);
    const idli = foodsDb.rows.find((r: any) => r.values['sourceId'] === '2701234');
    expect(idli.values['source']).toBe('usda');
    expect(idli.values['aliases']).toBe('idli,steamed rice cake');
    const paneer = foodsDb.rows.find((r: any) => r.values['sourceId'] === '8906005010116');
    expect(paneer.values['source']).toBe('off');
    expect(paneer.values['brand']).toBe('Amul');

    const servingsDb = JSON.parse(files.servings!);
    expect(servingsDb.rows.filter((r: any) => r.values['food']?.[0] === idli.id)).toHaveLength(1);
    expect(servingsDb.rows.filter((r: any) => r.values['food']?.[0] === paneer.id)).toHaveLength(1);

    expect(searchFoods(files.foods, files.servings, 'idli').results).toHaveLength(1);
    const amul = searchFoods(files.foods, files.servings, 'amul paneer').results[0];
    expect(amul?.source).toBe('off');
    expect(amul?.brand).toBe('Amul');

    const again = prepareCacheExternalFoods(files, { foods: 2, servings: 2 }, batch, NOW);
    expect(again.created).toBe(0);
    expect(again.existing).toBe(3);
    expect(again.operations).toHaveLength(0);

    expect(() =>
      prepareCacheExternalFoods(
        files,
        { foods: 2, servings: 2 },
        [
          { name: 'Fine row', source: 'usda', sourceId: '999', calories: 100, protein: 1, carbs: 1, fat: 1 },
          { name: 'Bad source', source: 'custom', sourceId: '1', calories: 100, protein: 1, carbs: 1, fat: 1 } as any,
        ],
        NOW,
      ),
    ).toThrow(/source must be/);
    expect(JSON.parse(files.foods!).rows.some((r: any) => r.values['sourceId'] === '999')).toBe(false);
  });
});
