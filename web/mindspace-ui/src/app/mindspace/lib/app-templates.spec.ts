import { describe, expect, it } from 'vitest';
import { appQueries } from './app-composition';
import { appStarter } from './diary-app';
import { APPS_PATH } from './app-registry';
import {
  FOOD_DATABASE,
  GOAL_DATABASE,
  GYM_APP_PATH,
  gymStarter,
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
