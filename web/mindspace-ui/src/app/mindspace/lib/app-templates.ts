import { appStarter } from './diary-app';
import { parseDatabase } from './database';
import {
  parseAppComposition,
  validateAppComposition,
  type AppComposition,
  type AppNode,
} from './app-composition';
import { APPS_PATH, DEFAULT_APP_PATH, parseAppRegistry, type AppRegistry } from './app-registry';

export const GYM_APP_PATH = 'Apps/Gym.app.json';
export const FOOD_DATABASE = 'Fitness/Food diary.database.json';
export const GOAL_DATABASE = 'Fitness/Nutrition goals.database.json';

export interface TemplateFile {
  path: string;
  text: string;
  preserve?: boolean;
}
export interface ExistingVaultFile {
  path: string;
  text?: string;
  revision?: number;
}
export interface TemplateOperation {
  kind: 'create' | 'update';
  path: string;
  text: string;
  expectedRevision?: number;
}

const stack = (id: string, content: AppNode[]): AppNode => ({
  id,
  component: 'ui.stack',
  props: { gap: 16 },
  slots: { content },
});
const heading = (id: string, text: string): AppNode => ({
  id,
  component: 'ui.heading',
  props: { text, level: 1 },
});
const text = (id: string, value: string): AppNode => ({
  id,
  component: 'ui.text',
  props: { text: value },
});
const metric = (id: string, label: string, query: string): AppNode => ({
  id,
  component: 'ui.metric',
  props: { label },
  bindings: { value: { query, field: 'sum' } },
});

export function gymStarter(): { app: AppComposition; files: TemplateFile[] } {
  const legacy = appStarter();
  const entries = legacy.operations.find((op) => op.path === FOOD_DATABASE);
  const goals = legacy.operations.find((op) => op.path === GOAL_DATABASE);
  if (!entries?.text || !goals?.text) throw Error('The fitness databases are unavailable.');
  const food = (sum: string, list = false) => ({
    path: FOOD_DATABASE,
    sum,
    sumScale: 'quantity',
    filters: [{ property: 'date', state: 'date', compare: 'eq' as const }],
    sorts: [{ property: 'meal', direction: 'asc' as const }],
    limit: 50,
    ...(list ? { pageState: 'page' } : {}),
  });
  const target = (sum: string) => ({
    path: GOAL_DATABASE,
    sum,
    filters: [{ property: 'date', state: 'date', compare: 'lte' as const }],
    sorts: [{ property: 'date', direction: 'desc' as const }],
    window: 1,
    limit: 1,
  });
  const app: AppComposition = {
    version: 2,
    kind: 'mindspace-app',
    title: 'Gym',
    startScreen: 'today',
    state: { date: '', page: 0, goalPage: 0 },
    queries: {
      foods: food('calories', true),
      'eaten-protein': food('protein'),
      'eaten-carbs': food('carbs'),
      'eaten-fat': food('fat'),
      'target-calories': target('calories'),
      'target-protein': target('protein'),
      'target-carbs': target('carbs'),
      'target-fat': target('fat'),
      goals: {
        path: GOAL_DATABASE,
        sorts: [{ property: 'date', direction: 'desc' }],
        limit: 50,
        pageState: 'goalPage',
      },
    },
    variants: {},
    actions: {
      'save-food': {
        kind: 'save-record',
        query: 'foods',
        fields: [
          { property: 'food', required: true },
          { property: 'date', required: true },
          { property: 'meal', required: true },
          { property: 'serving', required: true },
          { property: 'quantity', required: true, min: 0.001, max: 1000 },
          { property: 'calories', required: true, min: 0, max: 10000 },
          { property: 'protein', required: true, min: 0, max: 1000 },
          { property: 'carbs', required: true, min: 0, max: 1000 },
          { property: 'fat', required: true, min: 0, max: 1000 },
        ],
      },
      'remove-food': { kind: 'delete-record', query: 'foods' },
      'save-goal': {
        kind: 'save-record',
        query: 'goals',
        fields: [
          { property: 'name', required: true },
          { property: 'date', required: true },
          { property: 'calories', required: true, min: 1, max: 10000 },
          { property: 'protein', required: true, min: 0, max: 1000 },
          { property: 'carbs', required: true, min: 0, max: 1000 },
          { property: 'fat', required: true, min: 0, max: 1000 },
        ],
      },
      'remove-goal': { kind: 'delete-record', query: 'goals' },
    },
    screens: [
      {
        id: 'today',
        title: 'Today',
        root: stack('today-root', [
          heading('today-title', 'Today'),
          text(
            'today-help',
            'Enter a diary date as YYYY-MM-DD. Totals multiply each per-serving value by the number of servings. The target is the latest goal on or before that date. No target is invented, and an empty day is not measured zero.',
          ),
          { id: 'today-date', component: 'ui.input', props: { label: 'Diary date', state: 'date' } },
          {
            id: 'today-metrics',
            component: 'ui.grid',
            props: { columns: 2 },
            slots: {
              content: [
                metric('eaten-calories', 'Calories eaten', 'foods'),
                metric('goal-calories', 'Calorie target', 'target-calories'),
                metric('protein-eaten', 'Protein eaten', 'eaten-protein'),
                metric('protein-goal', 'Protein target', 'target-protein'),
                metric('carbs-eaten', 'Carbs eaten', 'eaten-carbs'),
                metric('carbs-goal', 'Carbs target', 'target-carbs'),
                metric('fat-eaten', 'Fat eaten', 'eaten-fat'),
                metric('fat-goal', 'Fat target', 'target-fat'),
              ],
            },
          },
          {
            id: 'today-food',
            component: 'ui.records',
            props: { query: 'foods', empty: 'Nothing logged on this date.' },
          },
          { id: 'today-pages', component: 'ui.pagination', props: { query: 'foods', label: 'Food' } },
        ]),
      },
      {
        id: 'diary',
        title: 'Diary',
        root: stack('diary-root', [
          heading('diary-title', 'Diary'),
          { id: 'diary-date', component: 'ui.input', props: { label: 'Diary date', state: 'date' } },
          { id: 'food-form', component: 'ui.record-form', props: { action: 'save-food', label: 'Save food' } },
          {
            id: 'food-table',
            component: 'ui.record-table',
            props: {
              query: 'foods',
              fields: 'food,meal,serving,quantity,calories,protein,carbs,fat',
              editForm: 'food-form',
              deleteAction: 'remove-food',
              empty: 'Nothing logged on this date.',
            },
          },
        ]),
      },
      {
        id: 'targets',
        title: 'Targets',
        root: stack('targets-root', [
          heading('targets-title', 'Targets'),
          text(
            'targets-help',
            'A goal applies from its effective date until a later goal. Saving a goal does not change earlier dates or existing food logs.',
          ),
          { id: 'goal-form', component: 'ui.record-form', props: { action: 'save-goal', label: 'Save target' } },
          {
            id: 'goal-table',
            component: 'ui.record-table',
            props: {
              query: 'goals',
              fields: 'name,date,calories,protein,carbs,fat',
              editForm: 'goal-form',
              deleteAction: 'remove-goal',
              empty: 'No targets yet.',
            },
          },
          { id: 'goal-pages', component: 'ui.pagination', props: { query: 'goals', label: 'Targets' } },
        ]),
      },
    ],
    theme: { accent: 'teal' },
  };
  parseAppComposition(JSON.stringify(app));
  validateAppComposition(JSON.stringify(app), {
    [FOOD_DATABASE]: entries.text,
    [GOAL_DATABASE]: goals.text,
  });
  return {
    app,
    files: [
      { path: FOOD_DATABASE, text: entries.text, preserve: true },
      { path: GOAL_DATABASE, text: goals.text, preserve: true },
      { path: GYM_APP_PATH, text: JSON.stringify(app, null, 2) },
    ],
  };
}

export function databaseSchemaCompatible(existing: string, expected: string) {
  const current = parseDatabase(existing),
    required = parseDatabase(expected);
  for (const property of required.properties) {
    const found = current.properties.find((item) => item.id === property.id);
    if (!found || found.type !== property.type)
      throw Error('The existing database is missing ' + property.id + '. Nothing was written.');
    for (const option of property.options ?? [])
      if (!found.options?.includes(option))
        throw Error('The existing database is missing the ' + option + ' option. Nothing was written.');
  }
}

function registryText(source: string, hasDefault: boolean) {
  const registry: AppRegistry = source.trim()
    ? parseAppRegistry(source)
    : {
        version: 1,
        kind: 'mindspace-apps',
        active: hasDefault ? 'default' : 'gym',
        apps: hasDefault
          ? [{ id: 'default', title: 'App', path: DEFAULT_APP_PATH, access: 'read' }]
          : [],
      };
  if (registry.apps.some((app) => app.id === 'gym' || app.path === GYM_APP_PATH))
    throw Error('The gym app is already installed.');
  if (registry.apps.length >= 12) throw Error('A vault can list 1–12 apps.');
  registry.apps.push({ id: 'gym', title: 'Gym', path: GYM_APP_PATH, access: 'read' });
  if (!source.trim() && !hasDefault) registry.active = 'gym';
  return JSON.stringify(registry, null, 2);
}

export function planGymInstall(existing: ExistingVaultFile[] = []): TemplateOperation[] {
  const starter = gymStarter();
  const ops: TemplateOperation[] = [];
  for (const file of starter.files) {
    const found = existing.find((item) => item.path === file.path);
    if (found) {
      if (!file.preserve) throw Error('"' + file.path + '" already exists. Nothing was written.');
      if (typeof found.text !== 'string')
        throw Error('Read ' + file.path + ' before installing. Nothing was written.');
      databaseSchemaCompatible(found.text, file.text);
      continue;
    }
    ops.push({ kind: 'create', path: file.path, text: file.text });
  }
  const registry = existing.find((item) => item.path === APPS_PATH);
  const hasDefault = existing.some((item) => item.path === DEFAULT_APP_PATH);
  const text = registryText(registry?.text ?? '', hasDefault);
  if (registry) {
    if (!Number.isInteger(registry.revision) || Number(registry.revision) < 1)
      throw Error('Read the app list revision before installing. Nothing was written.');
    ops.push({ kind: 'update', path: APPS_PATH, text, expectedRevision: registry.revision });
  } else ops.push({ kind: 'create', path: APPS_PATH, text });
  return ops;
}
