import { describe, expect, it } from 'vitest';
import { appQueries } from './app-composition';
import { appStarter } from './diary-app';
import { APPS_PATH } from './app-registry';
import {
  EXPLORE_APP_PATH,
  EXPLORE_PLACES,
  EXPLORE_PRESET,
  FOOD_DATABASE,
  GOAL_DATABASE,
  GYM_APP_PATH,
  exploreStarter,
  gymStarter,
  planExploreInstall,
  planGymInstall,
} from './app-templates';

const row = (id: string, values: Record<string, unknown>) => ({
  id,
  created: '2026-11-30T00:00:00Z',
  updated: '2026-11-30T00:00:00Z',
  values,
});

describe('gym composition template', () => {
  it('uses the v1 food and goal schemas without replacing the v1 app', () => {
    const legacy = appStarter();
    const gym = gymStarter();
    expect(gym.files.find((file) => file.path === FOOD_DATABASE)?.text).toBe(
      legacy.operations.find((op) => op.path === FOOD_DATABASE)?.text,
    );
    expect(gym.files.find((file) => file.path === GOAL_DATABASE)?.text).toBe(
      legacy.operations.find((op) => op.path === GOAL_DATABASE)?.text,
    );
    expect(gym.files.some((file) => file.path === 'Mindspace.app.json')).toBe(false);
    expect(gym.app.screens.map((screen) => screen.id)).toEqual(['today', 'diary', 'targets']);
  });

  it('keeps existing logs and leaves a v1 app active', () => {
    const starter = gymStarter();
    const food = JSON.parse(starter.files[0].text);
    food.rows = [row('oats', { food: 'Oats', date: '2026-11-30', quantity: 2, calories: 100 })];
    const kept = JSON.stringify(food);
    const ops = planGymInstall([
      { path: 'Mindspace.app.json', text: '{"version":1}', revision: 4 },
      { path: FOOD_DATABASE, text: kept, revision: 3 },
      { path: GOAL_DATABASE, text: starter.files[1].text, revision: 2 },
    ]);
    expect(ops.map((op) => op.path)).toEqual([GYM_APP_PATH, APPS_PATH]);
    expect(ops.some((op) => op.path === FOOD_DATABASE)).toBe(false);
    const registry = JSON.parse(ops.find((op) => op.path === APPS_PATH)!.text);
    expect(registry.active).toBe('default');
    expect(registry.apps.map((app: { id: string }) => app.id)).toEqual(['default', 'gym']);
  });

  it('refuses a database whose schema no longer matches', () => {
    const starter = gymStarter();
    const food = JSON.parse(starter.files[0].text);
    food.properties = food.properties.filter((property: { id: string }) => property.id !== 'quantity');
    expect(() =>
      planGymInstall([{ path: FOOD_DATABASE, text: JSON.stringify(food), revision: 1 }]),
    ).toThrow(/quantity/);
  });

  it('scales servings and chooses the goal already in effect', () => {
    const starter = gymStarter();
    const food = JSON.parse(starter.files[0].text);
    const goals = JSON.parse(starter.files[1].text);
    food.rows = [
      row('oats', {
        food: 'Oats',
        date: '2026-11-30',
        meal: 'Breakfast',
        serving: 'bowl',
        quantity: 2,
        calories: 100,
        protein: 10,
        carbs: 20,
        fat: 5,
      }),
    ];
    goals.rows = [
      row('nov', { name: 'November', date: '2026-11-01', calories: 2000, protein: 150, carbs: 200, fat: 60 }),
      row('dec', { name: 'December', date: '2026-12-01', calories: 9000, protein: 1, carbs: 1, fat: 1 }),
    ];
    const files = { [FOOD_DATABASE]: JSON.stringify(food), [GOAL_DATABASE]: JSON.stringify(goals) };
    const source = JSON.stringify(starter.app);
    const eaten = appQueries(starter.app, files, { date: '2026-11-30', page: 0, goalPage: 0 }).foods;
    const target = appQueries(starter.app, files, { date: '2026-11-30', page: 0, goalPage: 0 })[
      'target-calories'
    ];
    expect(eaten.sum).toBe(200);
    expect(eaten.count).toBe(1);
    expect(target.sum).toBe(2000);
    expect(target.rows[0].id).toBe('nov');
    expect(appQueries(starter.app, files, { date: '', page: 0, goalPage: 0 }).foods.count).toBe(0);
    expect(source).toContain('Gym');
  });
});

describe('explore world template', () => {
  it('adds an app without rewriting place notes or an existing places database', () => {
    const starter = exploreStarter();
    const places = JSON.parse(starter.files.find((file) => file.path === EXPLORE_PLACES)!.text);
    places.rows = [row('leh', { name: 'Leh', country: 'India', lat: 34.1526, lon: 77.5771, wishlist: true, note: 'Places/Leh.md' })];
    const kept = JSON.stringify(places);
    const ops = planExploreInstall([
      { path: 'Mindspace.app.json', text: '{"version":1}', revision: 2 },
      { path: 'Places/Leh.md', text: '# Leh', revision: 4 },
      { path: EXPLORE_PLACES, text: kept, revision: 3 },
    ]);
    expect(ops.some((op) => op.path === 'Places/Leh.md' || op.path === 'Mindspace.app.json')).toBe(false);
    expect(ops.some((op) => op.path === EXPLORE_PLACES)).toBe(false);
    expect(ops.map((op) => op.path)).toContain(EXPLORE_APP_PATH);
    expect(ops.map((op) => op.path)).toContain(EXPLORE_PRESET);
    const registry = JSON.parse(ops.find((op) => op.path === APPS_PATH)!.text);
    expect(registry.active).toBe('default');
    expect(registry.apps.map((app: { id: string }) => app.id)).toContain('explore');
    const app = JSON.parse(ops.find((op) => op.path === EXPLORE_APP_PATH)!.text);
    expect(app.theme.colorScheme).toBe('inherit');
    expect(app.theme.useVault).toBe(true);
    expect(app.screens.some((screen: { root: { slots?: { content?: { component: string }[] } } }) =>
      JSON.stringify(screen).includes('preset:place-title'),
    )).toBe(true);
  });
});
