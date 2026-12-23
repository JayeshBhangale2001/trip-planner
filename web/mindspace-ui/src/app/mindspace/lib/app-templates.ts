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
export const WALLET_SMS_APP_PATH = 'Apps/WalletSms.app.json';
export const WALLET_SMS_TRANSACTIONS = 'Wallet SMS/Transactions.database.json';
export const WALLET_SMS_MAPPINGS = 'Wallet SMS/AccountMappings.database.json';
export const WALLET_SMS_CATEGORIES = 'Wallet SMS/MerchantCategories.database.json';
export const WALLET_SMS_TEMPLATES = 'Wallet SMS/Templates.database.json';
export const WALLET_SMS_DEVICES = 'Wallet SMS/Devices.database.json';
export const WALLET_SMS_SETTINGS = 'Wallet SMS/Settings.database.json';
export const WALLET_SMS_MERCHANT_TITLE_PRESET =
  'Components/Wallet/Merchant title.app-component.json';
export const WALLET_SMS_AMOUNT_VALUE_PRESET =
  'Components/Wallet/Amount value.app-component.json';
export const WALLET_SMS_CATEGORY_VALUE_PRESET =
  'Components/Wallet/Category value.app-component.json';
export const WALLET_SMS_DATE_VALUE_PRESET =
  'Components/Wallet/Date value.app-component.json';
export const WALLET_SMS_STATUS_VALUE_PRESET =
  'Components/Wallet/Status value.app-component.json';
export const WALLET_SMS_REVIEW_BUTTON_PRESET =
  'Components/Wallet/Review button.app-component.json';
export const WALLET_SMS_NEEDS_REVIEW_METRIC_PRESET =
  'Components/Wallet/Needs review metric.app-component.json';
export const WALLET_SMS_SYNCED_METRIC_PRESET =
  'Components/Wallet/Synced metric.app-component.json';
export const WALLET_SMS_COMPONENT_PRESETS = [
  WALLET_SMS_MERCHANT_TITLE_PRESET,
  WALLET_SMS_AMOUNT_VALUE_PRESET,
  WALLET_SMS_CATEGORY_VALUE_PRESET,
  WALLET_SMS_DATE_VALUE_PRESET,
  WALLET_SMS_STATUS_VALUE_PRESET,
  WALLET_SMS_REVIEW_BUTTON_PRESET,
  WALLET_SMS_NEEDS_REVIEW_METRIC_PRESET,
  WALLET_SMS_SYNCED_METRIC_PRESET,
];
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

function registryText(
  source: string,
  hasDefault: boolean,
  app: { id: string; title: string; path: string },
) {
  const registry: AppRegistry = source.trim()
    ? parseAppRegistry(source)
    : {
        version: 1,
        kind: 'mindspace-apps',
        active: hasDefault ? 'default' : app.id,
        apps: hasDefault
          ? [{ id: 'default', title: 'App', path: DEFAULT_APP_PATH, access: 'read' }]
          : [],
      };
  if (registry.apps.some((item) => item.id === app.id || item.path === app.path))
    throw Error('The ' + app.title + ' app is already installed.');
  if (registry.apps.length >= 12) throw Error('A vault can list 1–12 apps.');
  registry.apps.push({ id: app.id, title: app.title, path: app.path, access: 'read' });
  if (!source.trim() && !hasDefault) registry.active = app.id;
  return JSON.stringify(registry, null, 2);
}

function planInstall(
  starter: { files: TemplateFile[] },
  app: { id: string; title: string; path: string },
  existing: ExistingVaultFile[],
): TemplateOperation[] {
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
  const text = registryText(registry?.text ?? '', hasDefault, app);
  if (registry) {
    if (!Number.isInteger(registry.revision) || Number(registry.revision) < 1)
      throw Error('Read the app list revision before installing. Nothing was written.');
    ops.push({ kind: 'update', path: APPS_PATH, text, expectedRevision: registry.revision });
  } else ops.push({ kind: 'create', path: APPS_PATH, text });
  return ops;
}

export function planGymInstall(existing: ExistingVaultFile[] = []): TemplateOperation[] {
  return planInstall(gymStarter(), { id: 'gym', title: 'Gym', path: GYM_APP_PATH }, existing);
}

export const EXPLORE_APP_PATH = 'Apps/Explore.app.json';
export const EXPLORE_PLACES = 'Apps/Explore/Places.database.json';
export const EXPLORE_TRIPS = 'Apps/Explore/Trips.database.json';
export const EXPLORE_PRESET = 'Components/Explore/Place title.app-component.json';

function emptyDatabase(
  name: string,
  properties: {
    id: string;
    name: string;
    type: string;
    options?: string[];
    database?: string;
    numberFormat?: string;
    numberScale?: number;
    dateFormat?: string;
  }[],
) {
  return JSON.stringify(
    {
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
          sorts: [],
        },
      ],
      templates: [],
    },
    null,
    2,
  );
}

export function exploreStarter(): { app: AppComposition; files: TemplateFile[] } {
  const places = emptyDatabase('Explore places', [
    { id: 'name', name: 'Name', type: 'title' },
    {
      id: 'country',
      name: 'Country',
      type: 'select',
      options: ['India', 'Nepal', 'Bhutan', 'Sri Lanka', 'Other'],
    },
    { id: 'region', name: 'Region', type: 'text' },
    { id: 'lat', name: 'Latitude', type: 'number' },
    { id: 'lon', name: 'Longitude', type: 'number' },
    { id: 'maps', name: 'Google Maps', type: 'text' },
    { id: 'note', name: 'Vault note', type: 'text' },
    { id: 'wishlist', name: 'Wishlist', type: 'checkbox' },
  ]);
  const trips = emptyDatabase('Explore trips', [
    { id: 'name', name: 'Trip', type: 'title' },
    { id: 'place', name: 'Place', type: 'relation', database: EXPLORE_PLACES },
    { id: 'days', name: 'Days', type: 'number' },
    { id: 'note', name: 'Note', type: 'text' },
  ]);
  const preset = JSON.stringify(
    {
      schemaVersion: 1,
      kind: 'mindspace-app-component',
      id: 'place-title',
      name: 'Place title',
      version: 1,
      disabled: false,
      previous: [],
      definition: { base: 'ui.heading', props: { text: 'Place', level: 3 } },
    },
    null,
    2,
  );
  const app: AppComposition = {
    version: 2,
    kind: 'mindspace-app',
    title: 'Explore World',
    startScreen: 'map',
    state: { place: '', page: 0, tripPage: 0 },
    queries: {
      places: { path: EXPLORE_PLACES, limit: 20, pageState: 'page' },
      wishlist: {
        path: EXPLORE_PLACES,
        filters: [{ property: 'wishlist', equals: true }],
        limit: 20,
      },
      trips: { path: EXPLORE_TRIPS, limit: 20, pageState: 'tripPage' },
    },
    variants: {},
    actions: {
      'save-place': {
        kind: 'save-record',
        query: 'places',
        fields: [
          { property: 'name', required: true },
          { property: 'country', required: true },
          { property: 'region' },
          { property: 'lat', required: true, min: -90, max: 90 },
          { property: 'lon', required: true, min: -180, max: 180 },
          { property: 'maps' },
          { property: 'note' },
          { property: 'wishlist' },
        ],
      },
      'remove-place': { kind: 'delete-record', query: 'places' },
      'save-trip': {
        kind: 'save-record',
        query: 'trips',
        fields: [
          { property: 'name', required: true },
          { property: 'place', required: true, query: 'places', maxItems: 1 },
          { property: 'days', required: true, min: 1, max: 365 },
          { property: 'note' },
        ],
      },
      'remove-trip': { kind: 'delete-record', query: 'trips' },
    },
    screens: [
      {
        id: 'map',
        title: 'Map',
        root: stack('map-root', [
          heading('map-title', 'Places to explore'),
          text(
            'map-help',
            'Notes such as Places/Leh.md stay in the vault. This app does not edit them. Add a place in Places to see it here, then open the same coordinates in Google Maps.',
          ),
          {
            id: 'world-map',
            component: 'ui.map',
            props: { query: 'places', state: 'place', lat: 'lat', lon: 'lon', label: 'name' },
          },
          {
            id: 'selected-place',
            component: 'ui.record-detail',
            props: { query: 'places', state: 'place' },
          },
          {
            id: 'place-list',
            component: 'ui.records',
            props: { query: 'places', empty: 'No places yet. Add one without changing your notes.' },
            slots: {
              row: [
                {
                  id: 'place-card',
                  component: 'ui.card',
                  slots: {
                    content: [
                      {
                        id: 'place-name',
                        component: 'preset:place-title',
                        bindings: { text: { row: 'name' } },
                      },
                      {
                        id: 'place-country',
                        component: 'ui.record-value',
                        props: { property: 'country' },
                      },
                      {
                        id: 'place-region',
                        component: 'ui.record-value',
                        props: { property: 'region' },
                      },
                      {
                        id: 'place-maps',
                        component: 'ui.record-value',
                        props: { property: 'maps', label: 'Google Maps' },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ]),
      },
      {
        id: 'places',
        title: 'Places',
        root: stack('places-root', [
          heading('places-title', 'Places'),
          text(
            'places-help',
            'Store a Google Maps link as text, for example https://www.google.com/maps/search/?api=1&query=34.1526,77.5771. The vault note field is only a path reminder.',
          ),
          { id: 'place-form', component: 'ui.record-form', props: { action: 'save-place', label: 'Save place' } },
          {
            id: 'place-table',
            component: 'ui.record-table',
            props: {
              query: 'places',
              fields: 'name,country,region,lat,lon,wishlist',
              editForm: 'place-form',
              deleteAction: 'remove-place',
              empty: 'No places yet.',
            },
          },
          { id: 'place-pages', component: 'ui.pagination', props: { query: 'places', label: 'Places' } },
        ]),
      },
      {
        id: 'trips',
        title: 'Trips',
        root: stack('trips-root', [
          heading('trips-title', 'Trips'),
          { id: 'trip-form', component: 'ui.record-form', props: { action: 'save-trip', label: 'Save trip' } },
          {
            id: 'trip-table',
            component: 'ui.record-table',
            props: {
              query: 'trips',
              fields: 'name,place,days,note',
              editForm: 'trip-form',
              deleteAction: 'remove-trip',
              empty: 'No trips yet.',
            },
          },
          { id: 'trip-pages', component: 'ui.pagination', props: { query: 'trips', label: 'Trips' } },
        ]),
      },
      {
        id: 'wishlist',
        title: 'Wishlist',
        root: stack('wishlist-root', [
          heading('wishlist-title', 'Wishlist'),
          text('wishlist-help', 'Wishlist places are the ones you marked on the place form. Notes are not copied here.'),
          {
            id: 'wishlist-list',
            component: 'ui.records',
            props: { query: 'wishlist', empty: 'Nothing is on the wishlist yet.' },
          },
        ]),
      },
    ],
    theme: { accent: 'teal', colorScheme: 'inherit', useVault: true },
  };
  parseAppComposition(JSON.stringify(app));
  validateAppComposition(JSON.stringify(app), {
    [EXPLORE_PLACES]: places,
    [EXPLORE_TRIPS]: trips,
    [EXPLORE_PRESET]: preset,
  });
  return {
    app,
    files: [
      { path: EXPLORE_PLACES, text: places, preserve: true },
      { path: EXPLORE_TRIPS, text: trips, preserve: true },
      { path: EXPLORE_PRESET, text: preset },
      { path: EXPLORE_APP_PATH, text: JSON.stringify(app, null, 2) },
    ],
  };
}

export function planExploreInstall(existing: ExistingVaultFile[] = []): TemplateOperation[] {
  return planInstall(
    exploreStarter(),
    { id: 'explore', title: 'Explore World', path: EXPLORE_APP_PATH },
    existing,
  );
}

export function walletSmsStarter(): { app: AppComposition; files: TemplateFile[] } {
  const transactions = emptyDatabase('Transactions', [
    { id: 'name', name: 'Merchant', type: 'title' },
    { id: 'fingerprint', name: 'Fingerprint', type: 'text' },
    { id: 'sender', name: 'Sender', type: 'text' },
    { id: 'rawbody', name: 'Raw SMS', type: 'text' },
    { id: 'receivedat', name: 'Received at', type: 'text' },
    { id: 'transactiondate', name: 'Transaction date', type: 'date', dateFormat: 'll' },
    { id: 'amountminor', name: 'Amount', type: 'number', numberFormat: 'rupee', numberScale: 100 },
    { id: 'currency', name: 'Currency', type: 'select', options: ['INR'] },
    { id: 'kind', name: 'Type', type: 'select', options: ['expense', 'income', 'transfer', 'repayment', 'unknown'] },
    { id: 'merchant', name: 'Parsed merchant', type: 'text' },
    { id: 'accountkey', name: 'Bank account key', type: 'text' },
    { id: 'walletaccount', name: 'Wallet account', type: 'text' },
    { id: 'category', name: 'Category', type: 'text' },
    {
      id: 'status',
      name: 'Status',
      type: 'select',
      options: ['Review', 'Queued', 'Sending', 'Synced', 'Ignored', 'Linked', 'Uncertain'],
    },
    { id: 'reasons', name: 'Reasons', type: 'text' },
    { id: 'templateid', name: 'Template', type: 'text' },
    { id: 'walletrecordid', name: 'Wallet record', type: 'text' },
    { id: 'syncmarker', name: 'Sync marker', type: 'text' },
    { id: 'reference', name: 'Bank reference', type: 'text' },
  ]);
  const mappings = emptyDatabase('Account mappings', [
    { id: 'name', name: 'Source account', type: 'title' },
    { id: 'sourcekey', name: 'Bank account key', type: 'text' },
    { id: 'walletaccountid', name: 'Wallet account ID', type: 'text' },
    { id: 'walletaccountname', name: 'To Wallet account', type: 'text' },
    { id: 'currency', name: 'Currency', type: 'select', options: ['INR'] },
  ]);
  const categories = emptyDatabase('Merchant categories', [
    { id: 'name', name: 'Merchant', type: 'title' },
    { id: 'merchantkey', name: 'Merchant key', type: 'text' },
    { id: 'categoryid', name: 'Category ID', type: 'text' },
    { id: 'categoryname', name: 'Category', type: 'text' },
  ]);
  const templates = emptyDatabase('Templates', [
    { id: 'name', name: 'Template', type: 'title' },
    { id: 'senderpattern', name: 'Sender pattern', type: 'text' },
    { id: 'spec', name: 'Compiled spec', type: 'text' },
    { id: 'enabled', name: 'Enabled', type: 'checkbox' },
    { id: 'hits', name: 'Hits', type: 'number' },
    { id: 'origin', name: 'Origin', type: 'select', options: ['manual', 'ai'] },
  ]);
  const devices = emptyDatabase('Devices', [
    { id: 'name', name: 'Device', type: 'title' },
    { id: 'deviceid', name: 'Device ID', type: 'text' },
    { id: 'label', name: 'Label', type: 'text' },
    { id: 'lastseen', name: 'Last seen', type: 'text' },
    { id: 'revoked', name: 'Revoked', type: 'checkbox' },
  ]);
  const settings = (() => {
    const database = JSON.parse(
      emptyDatabase('Settings', [
        { id: 'name', name: 'Settings', type: 'title' },
        { id: 'autosync', name: 'Auto-sync', type: 'checkbox' },
        { id: 'reviewfirst', name: 'Review first', type: 'checkbox' },
      ]),
    ) as { rows: unknown[] };
    database.rows.push({
      id: 'settings',
      created: '2026-12-23',
      updated: '2026-12-23',
      values: { name: 'Settings', autosync: true, reviewfirst: true },
    });
    return JSON.stringify(database, null, 2);
  })();
  const byStatus = (status: string) => [{ property: 'status', equals: status }];
  const card = (id: string, content: AppNode[]): AppNode => ({
    id,
    component: 'ui.card',
    slots: { content },
  });
  const subhead = (id: string, value: string): AppNode => ({
    id,
    component: 'ui.heading',
    props: { text: value, level: 2 },
  });
  // Directly MCP-createable/editable wallet components (existing preset system):
  // instances below carry only bindings; editing a definition via
  // prepare_app_component_definition changes every screen that uses it.
  const walletPreset = (
    id: string,
    name: string,
    definition: Record<string, unknown>,
  ): string =>
    JSON.stringify(
      {
        schemaVersion: 1,
        kind: 'mindspace-app-component',
        id,
        name,
        version: 1,
        disabled: false,
        previous: [],
        definition,
      },
      null,
      2,
    );
  const walletPresets: Record<string, string> = {
    [WALLET_SMS_MERCHANT_TITLE_PRESET]: walletPreset('wallet-merchant-title', 'Wallet merchant title', {
      base: 'ui.heading',
      props: { text: 'Merchant', level: 3 },
    }),
    [WALLET_SMS_AMOUNT_VALUE_PRESET]: walletPreset('wallet-amount-value', 'Wallet amount value', {
      base: 'ui.record-value',
      props: { property: 'amountminor', label: 'Amount', showLabel: false },
    }),
    [WALLET_SMS_CATEGORY_VALUE_PRESET]: walletPreset('wallet-category-value', 'Wallet category value', {
      base: 'ui.record-value',
      props: { property: 'category', showLabel: false },
    }),
    [WALLET_SMS_DATE_VALUE_PRESET]: walletPreset('wallet-date-value', 'Wallet date value', {
      base: 'ui.record-value',
      props: { property: 'transactiondate', label: 'Date', showLabel: false },
    }),
    [WALLET_SMS_STATUS_VALUE_PRESET]: walletPreset('wallet-status-value', 'Wallet status value', {
      base: 'ui.record-value',
      props: { property: 'status', showLabel: false, labels: 'Review=Needs check,Uncertain=Needs check' },
    }),
    [WALLET_SMS_REVIEW_BUTTON_PRESET]: walletPreset('wallet-review-button', 'Wallet review button', {
      base: 'ui.button',
      props: { label: 'Review', action: 'review-row' },
    }),
    [WALLET_SMS_NEEDS_REVIEW_METRIC_PRESET]: walletPreset(
      'wallet-needs-review-metric',
      'Wallet needs review metric',
      { base: 'ui.metric', props: { label: 'Needs review', icon: '!', tone: 'warn' } },
    ),
    [WALLET_SMS_SYNCED_METRIC_PRESET]: walletPreset('wallet-synced-metric', 'Wallet synced metric', {
      base: 'ui.metric',
      props: { label: 'Synced today', icon: 'refresh', tone: 'good', format: 'inr' },
    }),
  };
  const app: AppComposition = {
    version: 2,
    kind: 'mindspace-app',
    title: 'Wallet SMS',
    startScreen: 'review',
    state: {
      selectedId: '',
      txPage: 0,
      histPage: 0,
      mapPage: 0,
      smsDeviceToken: '',
      today: '',
      smsPermission: 'Not checked',
      smsPermissionTone: 'warn',
      walletConnection: 'Not checked',
      walletConnectionTone: 'warn',
      autoSync: true,
      reviewFirst: true,
      settingsId: '', 
    },
    queries: {
      transactions: {
        path: WALLET_SMS_TRANSACTIONS,
        sorts: [{ property: 'receivedat', direction: 'desc' }],
        limit: 50,
        pageState: 'txPage',
      },
      review: {
        path: WALLET_SMS_TRANSACTIONS,
        filters: byStatus('Review'),
        sorts: [{ property: 'receivedat', direction: 'desc' }],
        limit: 50,
      },
      synced: { path: WALLET_SMS_TRANSACTIONS, filters: byStatus('Synced'), limit: 50 },
      syncedToday: {
        path: WALLET_SMS_TRANSACTIONS,
        filters: [
          { property: 'status', equals: 'Synced' },
          { property: 'transactiondate', state: 'today', compare: 'eq' },
        ],
        sum: 'amountminor',
        sumScale: 0.01,
        limit: 50,
      },
      uncertain: { path: WALLET_SMS_TRANSACTIONS, filters: byStatus('Uncertain'), limit: 50 },
      history: {
        path: WALLET_SMS_TRANSACTIONS,
        sorts: [{ property: 'receivedat', direction: 'desc' }],
        limit: 50,
        pageState: 'histPage',
      },
      mappings: {
        path: WALLET_SMS_MAPPINGS,
        sorts: [{ property: 'name', direction: 'asc' }],
        limit: 50,
        pageState: 'mapPage',
      },
      categories: {
        path: WALLET_SMS_CATEGORIES,
        sorts: [{ property: 'name', direction: 'asc' }],
        limit: 50,
      },
      templates: {
        path: WALLET_SMS_TEMPLATES,
        sorts: [{ property: 'name', direction: 'asc' }],
        limit: 50,
      },
      devices: {
        path: WALLET_SMS_DEVICES,
        sorts: [{ property: 'name', direction: 'asc' }],
        limit: 50,
      },
      settings: { path: WALLET_SMS_SETTINGS, limit: 1 },
    },
    variants: {},
    actions: {
      'save-transaction': {
        kind: 'save-record',
        query: 'transactions',
        fields: [
          { property: 'name', required: true },
          { property: 'fingerprint' },
          { property: 'sender' },
          { property: 'rawbody' },
          { property: 'receivedat' },
          { property: 'transactiondate' },
          { property: 'amountminor', min: 0, max: 10000000000 },
          { property: 'currency' },
          { property: 'kind', required: true },
          { property: 'merchant' },
          { property: 'accountkey' },
          { property: 'walletaccount' },
          { property: 'category' },
          { property: 'status' },
          { property: 'reasons' },
          { property: 'templateid' },
          { property: 'walletrecordid' },
          { property: 'syncmarker' },
          { property: 'reference' },
        ],
      },
      'save-pasted-sms': {
        kind: 'save-record',
        query: 'transactions',
        fields: [
          { property: 'name', required: true },
          { property: 'sender' },
          { property: 'rawbody' },
          { property: 'receivedat' },
          { property: 'amountminor', min: 0, max: 10000000000 },
          { property: 'currency' },
          { property: 'kind' },
          { property: 'merchant' },
          { property: 'accountkey' },
          { property: 'status' },
        ],
      },
      'save-review-transaction': {
        kind: 'save-record',
        query: 'review',
        fields: [
          { property: 'name', required: true },
          { property: 'fingerprint' },
          { property: 'sender' },
          { property: 'rawbody' },
          { property: 'receivedat' },
          { property: 'transactiondate' },
          { property: 'amountminor', min: 0, max: 10000000000 },
          { property: 'currency' },
          { property: 'kind', required: true },
          { property: 'merchant' },
          { property: 'accountkey' },
          { property: 'walletaccount' },
          { property: 'category' },
          { property: 'status' },
          { property: 'reasons' },
          { property: 'templateid' },
          { property: 'walletrecordid' },
          { property: 'syncmarker' },
          { property: 'reference' },
        ],
      },
      'save-review-detail': {
        kind: 'save-record',
        query: 'transactions',
        fields: [
          { property: 'name', required: true },
          { property: 'amountminor', min: 0, max: 10000000000 },
          { property: 'category' },
        ],
        onSuccess: 'sync-wallet',
      },
      'select-row': { kind: 'set-state', state: 'selectedId', value: { row: 'id' } },
      'open-detail': { kind: 'navigate', screen: 'detail' },
      'review-row': { kind: 'sequence', actions: ['select-row', 'open-detail'] },
      'back-to-review': { kind: 'navigate', screen: 'review' },
      'ignore-transaction': {
        kind: 'save-record',
        query: 'transactions',
        fields: [{ property: 'status' }],
        patch: { recordState: 'selectedId', values: { status: 'Ignored' } },
      },
      'dismiss-transaction': { kind: 'sequence', actions: ['ignore-transaction', 'back-to-review'] },
      'remove-review-transaction': { kind: 'delete-record', query: 'review' },
      'remove-transaction': { kind: 'delete-record', query: 'transactions' },
      'save-mapping': {
        kind: 'save-record',
        query: 'mappings',
        fields: [
          { property: 'name', required: true },
          { property: 'sourcekey', required: true },
          { property: 'walletaccountid', required: true },
          { property: 'walletaccountname' },
          { property: 'currency' },
        ],
      },
      'remove-mapping': { kind: 'delete-record', query: 'mappings' },
      'save-category': {
        kind: 'save-record',
        query: 'categories',
        fields: [
          { property: 'name', required: true },
          { property: 'merchantkey', required: true },
          { property: 'categoryid' },
          { property: 'categoryname' },
        ],
      },
      'remove-category': { kind: 'delete-record', query: 'categories' },
      'save-template': {
        kind: 'save-record',
        query: 'templates',
        fields: [
          { property: 'name', required: true },
          { property: 'senderpattern' },
          { property: 'spec' },
          { property: 'enabled' },
          { property: 'hits', min: 0, max: 1000000000 },
          { property: 'origin' },
        ],
      },
      'remove-template': { kind: 'delete-record', query: 'templates' },
      'save-device': {
        kind: 'save-record',
        query: 'devices',
        fields: [
          { property: 'name', required: true },
          { property: 'deviceid' },
          { property: 'label' },
          { property: 'lastseen' },
          { property: 'revoked' },
        ],
      },
      'remove-device': { kind: 'delete-record', query: 'devices' },
      'set-settings-id': { kind: 'set-state', state: 'settingsId', value: 'settings' },
      'patch-auto-sync-on': {
        kind: 'save-record',
        query: 'settings',
        fields: [{ property: 'autosync' }],
        patch: { recordState: 'settingsId', values: { autosync: true } },
      },
      'patch-auto-sync-off': {
        kind: 'save-record',
        query: 'settings',
        fields: [{ property: 'autosync' }],
        patch: { recordState: 'settingsId', values: { autosync: false } },
      },
      'auto-sync-on': { kind: 'sequence', actions: ['set-settings-id', 'patch-auto-sync-on'] },
      'auto-sync-off': { kind: 'sequence', actions: ['set-settings-id', 'patch-auto-sync-off'] },
      'patch-review-first-on': {
        kind: 'save-record',
        query: 'settings',
        fields: [{ property: 'reviewfirst' }],
        patch: { recordState: 'settingsId', values: { reviewfirst: true } },
      },
      'patch-review-first-off': {
        kind: 'save-record',
        query: 'settings',
        fields: [{ property: 'reviewfirst' }],
        patch: { recordState: 'settingsId', values: { reviewfirst: false } },
      },
      'review-first-on': { kind: 'sequence', actions: ['set-settings-id', 'patch-review-first-on'] },
      'review-first-off': { kind: 'sequence', actions: ['set-settings-id', 'patch-review-first-off'] },
      'sync-wallet': {
        kind: 'invoke-connector',
        connector: 'wallet-budgetbakers',
        capability: 'sync-sms-transaction',
        payload: { transactionId: { state: 'selectedId' } },
      },
      'check-wallet': { kind: 'invoke-connector', connector: 'wallet-budgetbakers', capability: 'health', resultState: 'walletConnection', resultToneState: 'walletConnectionTone' },
      'load-wallet-accounts': {
        kind: 'invoke-connector',
        connector: 'wallet-budgetbakers',
        capability: 'list-accounts',
      },
      'load-wallet-categories': {
        kind: 'invoke-connector',
        connector: 'wallet-budgetbakers',
        capability: 'list-categories',
      },
      'save-sms-token': {
        kind: 'invoke-native',
        plugin: 'sms-sync',
        method: 'configure',
        payload: {
          deviceToken: { state: 'smsDeviceToken' },
          vault: { value: 'Wallet SMS' },
        },
      },
      'clear-sms-token': { kind: 'set-state', state: 'smsDeviceToken', value: '' },
      'configure-sms': { kind: 'sequence', actions: ['save-sms-token', 'clear-sms-token'] },
      'enable-sms': { kind: 'invoke-native', plugin: 'sms-sync', method: 'enable' },
      'check-sms': { kind: 'invoke-native', plugin: 'sms-sync', method: 'status', resultState: 'smsPermission', resultToneState: 'smsPermissionTone' },
      'check-setup': { kind: 'sequence', actions: ['check-sms', 'check-wallet'] },
      'preview-sms-import': {
        kind: 'invoke-native',
        plugin: 'sms-sync',
        method: 'count-recent',
        payload: { days: { value: 30 } },
      },
      'import-sms': {
        kind: 'invoke-native',
        plugin: 'sms-sync',
        method: 'import-recent',
        payload: { days: { value: 30 } },
      },
      'sync-sms-now': { kind: 'invoke-native', plugin: 'sms-sync', method: 'sync-now' },
      'disable-sms': { kind: 'invoke-native', plugin: 'sms-sync', method: 'disable' },
    },
    screens: [
      {
        id: 'review',
        title: 'Review',
        headerTitle: 'Wallet SMS',
        subtitle: 'Review queue',
        icon: 'search',
        root: stack('review-root', [
          {
            id: 'summary-card',
            component: 'ui.summary',
            slots: {
              content: [
                {
                  id: 'review-metrics',
                  component: 'ui.grid',
                  props: { columns: 2, mobileColumns: 2 },
                  slots: {
                    content: [
                      {
                        id: 'needs-review',
                        component: 'preset:wallet-needs-review-metric',
                        bindings: { value: { query: 'review', field: 'count' } },
                      },
                      {
                        id: 'synced-count',
                        component: 'preset:wallet-synced-metric',
                        bindings: { value: { query: 'syncedToday', field: 'sum' } },
                      },
                    ],
                  },
                },
              ],
            },
          },
          {
            id: 'review-list',
            component: 'ui.records',
            props: {
              query: 'review',
              empty: 'Nothing needs review. New transaction SMS will appear here.',
            },
            slots: {
              row: [
                card('row-card', [
                  {
                    id: 'row-stack',
                    component: 'ui.stack',
                    props: { gap: 8 },
                    slots: {
content: [
                        {
                          id: 'row-avatar',
                          component: 'ui.avatar',
                          props: {
                            icon: 'wallet',
                            variant: 'wordmark',
                            tones: 'Zomato=red,Paytm=blue,Blinkit=yellow,DMart Avenue=green,DMart=green',
                          },
                          bindings: { text: { row: 'name' } },
                        },
                        {
                          id: 'row-merchant',
                          component: 'preset:wallet-merchant-title',
                          bindings: { text: { row: 'name' } },
                        },
                        {
                          id: 'row-amount',
                          component: 'preset:wallet-amount-value',
                        },
                        {
                          id: 'row-meta',
                          component: 'ui.grid',
                          props: { columns: 2, mobileColumns: 2 },
                          slots: {
                            content: [
                              {
                                id: 'row-date',
                                component: 'preset:wallet-date-value',
                              },
                              {
                                id: 'row-category',
                                component: 'preset:wallet-category-value',
                              },
                            ],
                          },
                        },
                        {
                          id: 'row-status',
                          component: 'preset:wallet-status-value',
                        },
                        {
                          id: 'row-review',
                          component: 'preset:wallet-review-button',
                        },
                      ],
                    },
                  },
                ]),
              ],
            },
          },
        ]),
      },
      {
        id: 'detail',
        title: 'Review detail',
        hidden: true,
        hideNav: true,
        headerTitle: 'Review transaction',
        back: 'review',
        backTone: 'light',
        root: stack('detail-root', [
          {
            id: 'detail-record',
            component: 'ui.record-detail',
            props: { query: 'transactions', state: 'selectedId', icon: 'cart' },
            recordLayout: {
              columns: 1,
              sections: [
                {
                  id: 'transaction',
                  title: 'Transaction',
                  fields: [
                    { property: 'amountminor', label: 'Amount' },
                    {
                      property: 'receivedat',
                      label: 'Date',
                      dateFormat: 'relative',
                      includeTime: true,
                    },
                    { property: 'category' },
                    { property: 'reasons', label: 'Why this needs review' },
                  ],
                },
              ],
            },
          },
          {
            id: 'review-form',
            component: 'ui.record-form',
            props: {
              action: 'save-review-detail',
              label: 'Transaction details',
              recordState: 'selectedId',
              hideActions: true,
              hideRequired: true,
            },
          },
          {
            id: 'sms-record',
            component: 'ui.record-detail',
            props: { query: 'transactions', state: 'selectedId', variant: 'sms', icon: 'file', trailingIcon: 'chevronDown' },
            recordLayout: {
              columns: 1,
              sections: [
                {
                  id: 'original',
                  title: 'Original SMS',
                  fields: [{ property: 'rawbody', label: 'Original SMS' }],
                },
              ],
            },
          },
          {
            id: 'detail-actions',
            component: 'ui.action-bar',
            slots: {
              content: [
                {
                  id: 'sync-button',
                  component: 'ui.button',
                  props: { label: 'Approve and sync', form: 'review-form' },
                },
                {
                  id: 'edit-details-button',
                  component: 'ui.button',
                  props: { label: 'Edit details', focus: 'review-form', variant: 'outline' },
                },
                {
                  id: 'not-transaction-button',
                  component: 'ui.button',
                  props: { label: 'Not a transaction', action: 'dismiss-transaction', variant: 'link' },
                },
              ],
            },
          },
        ]),
      },
      {
        id: 'history',
        title: 'History',
        headerTitle: 'Wallet SMS',
        subtitle: 'History',
        icon: 'history',
        root: stack('history-root', [
          text(
            'history-help',
            'Every captured transaction, including synced and ignored ones. Synced rows no longer carry the raw SMS text.',
          ),
          card('history-card', [
            {
              id: 'history-table',
              component: 'ui.record-table',
              props: {
                query: 'history',
                fields: 'merchant,amountminor,currency,kind,status,walletrecordid,transactiondate',
                empty: 'No transactions yet.',
              },
            },
          ]),
          { id: 'history-pages', component: 'ui.pagination', props: { query: 'history', label: 'History' } },
        ]),
      },
      {
        id: 'learn',
        title: 'Learn',
        headerTitle: 'Wallet SMS',
        subtitle: 'Learn',
        icon: 'learn',
        root: stack('learn-root', [
          text(
            'learn-help',
            'Account mappings connect a bank account key (for example HDFC:ACCOUNT:9012) to your Wallet account. Merchant categories remember the Wallet category for a merchant. Learned formats come from corrected reviews.',
          ),
          subhead('mappings-title', 'Account mappings'),
          { id: 'mapping-form', component: 'ui.record-form', props: { action: 'save-mapping', label: 'Save mapping' } },
          {
            id: 'mapping-table',
            component: 'ui.record-table',
            props: {
              query: 'mappings',
              fields: 'name,sourcekey,walletaccountid,walletaccountname,currency',
              editForm: 'mapping-form',
              deleteAction: 'remove-mapping',
              empty: 'No account mappings yet.',
            },
          },
          { id: 'mapping-pages', component: 'ui.pagination', props: { query: 'mappings', label: 'Mappings' } },
          subhead('categories-title', 'Merchant categories'),
          { id: 'category-form', component: 'ui.record-form', props: { action: 'save-category', label: 'Save merchant category' } },
          {
            id: 'category-table',
            component: 'ui.record-table',
            props: {
              query: 'categories',
              fields: 'name,merchantkey,categoryid,categoryname',
              editForm: 'category-form',
              deleteAction: 'remove-category',
              empty: 'No merchant categories yet.',
            },
          },
          subhead('templates-title', 'Learned formats'),
          { id: 'template-form', component: 'ui.record-form', props: { action: 'save-template', label: 'Save learned format' } },
          {
            id: 'template-table',
            component: 'ui.record-table',
            props: {
              query: 'templates',
              fields: 'name,senderpattern,enabled,hits,origin',
              editForm: 'template-form',
              deleteAction: 'remove-template',
              empty: 'No learned formats yet.',
            },
          },
        ]),
      },
      {
        id: 'setup',
        title: 'Setup',
        headerTitle: 'Setup',
        headerAlign: 'center',
        back: 'review',
        backTone: 'accent',
        icon: 'settings',
        enterActions: 'check-setup',
        root: stack('setup-root', [
          card('sms-permission-card', [
            {
              id: 'sms-permission-row',
              component: 'ui.status-row',
              props: {
                label: 'SMS permission',
                icon: 'sms',
                value: 'Not checked',
                tone: 'warn',
                state: 'smsPermission',
                toneState: 'smsPermissionTone',
              },
            },
          ]),
          card('wallet-status-card', [
            {
              id: 'wallet-connection-row',
              component: 'ui.status-row',
              props: {
                label: 'Wallet by BudgetBakers',
                icon: 'wallet',
                value: 'Not checked',
                tone: 'warn',
                state: 'walletConnection',
                toneState: 'walletConnectionTone',
              },
            },
          ]),
          card('auto-sync-card', [
            {
              id: 'auto-sync-switch',
              component: 'ui.switch',
              props: {
                label: 'Auto-sync',
                subtitle: 'Only confident expenses sync automatically',
                state: 'autoSync',
                icon: 'refresh',
                query: 'settings',
                field: 'autosync',
                onAction: 'auto-sync-on',
                offAction: 'auto-sync-off',
              },
            },
          ]),
          card('review-first-card', [
            {
              id: 'review-first-switch',
              component: 'ui.switch',
              props: {
                label: 'Review first',
                state: 'reviewFirst',
                icon: 'shield',
                query: 'settings',
                field: 'reviewfirst',
                onAction: 'review-first-on',
                offAction: 'review-first-off',
              },
            },
          ]),
          {
            id: 'how-card',
            component: 'ui.card',
            props: { media: 'phone-message' },
            slots: {
              content: [
            subhead('how-title', 'How it works'),
            {
              id: 'how-step-1',
              component: 'ui.field-row',
              props: { label: '1' },
              slots: { content: [text('how-step-1-text', 'SMS stays on phone if OTP or balance only')] },
            },
            {
              id: 'how-step-2',
              component: 'ui.field-row',
              props: { label: '2' },
              slots: { content: [text('how-step-2-text', 'Uncertain items wait here')] },
            },
            {
              id: 'how-step-3',
              component: 'ui.field-row',
              props: { label: '3' },
              slots: { content: [text('how-step-3-text', 'Approved items sync to Wallet')] },
            },
              ],
            },
          },
          card('sms-card', [
            subhead('sms-capture-title', 'SMS capture'),
            text(
              'sms-capture-help',
              'Connect this phone to capture transaction SMS. OTP and balance-only messages stay on-device; uncertain transactions wait in Review. Enter the device token issued for this app.',
            ),
            {
              id: 'sms-token-input',
              component: 'ui.input',
              props: { label: 'Device token', state: 'smsDeviceToken' },
            },
            {
              id: 'sms-actions',
              component: 'ui.action-bar',
              slots: {
                content: [
                  { id: 'sms-configure-button', component: 'ui.button', props: { label: 'Save device token', action: 'configure-sms' } },
                  { id: 'sms-enable-button', component: 'ui.button', props: { label: 'Allow SMS access', action: 'enable-sms' } },
                  { id: 'sms-status-button', component: 'ui.button', props: { label: 'Check SMS capture', action: 'check-sms' } },
                  { id: 'sms-preview-button', component: 'ui.button', props: { label: 'Preview 30 days', action: 'preview-sms-import' } },
                  { id: 'sms-import-button', component: 'ui.button', props: { label: 'Import 30 days', action: 'import-sms' } },
                  { id: 'sms-sync-button', component: 'ui.button', props: { label: 'Sync now', action: 'sync-sms-now' } },
                  { id: 'sms-disable-button', component: 'ui.button', props: { label: 'Pause capture', action: 'disable-sms', variant: 'destructive' } },
                ],
              },
            },
          ]),
          card('wallet-card', [
            subhead('wallet-title', 'Wallet connection'),
            text(
              'setup-help',
              'Connect Wallet by BudgetBakers in Mindspace Settings > Connectors and grant create-record. Only confident expenses sync automatically; uncertain transactions stay in Review.',
            ),
            {
              id: 'wallet-actions',
              component: 'ui.action-bar',
              slots: {
                content: [
                  { id: 'check-button', component: 'ui.button', props: { label: 'Check connection', action: 'check-wallet' } },
                  { id: 'accounts-button', component: 'ui.button', props: { label: 'Load accounts', action: 'load-wallet-accounts' } },
                  { id: 'categories-button', component: 'ui.button', props: { label: 'Load categories', action: 'load-wallet-categories' } },
                ],
              },
            },
          ]),
          card('paste-card', [
            subhead('paste-title', 'Add a pasted SMS'),
            { id: 'paste-form', component: 'ui.record-form', props: { action: 'save-pasted-sms', label: 'Add pasted SMS' } },
            text(
              'setup-paste-help',
              'Web fallback: paste an SMS above to create a Review row. Live capture happens in the Mindspace APK.',
            ),
          ]),
          card('devices-card', [
            subhead('devices-title', 'Devices'),
            { id: 'device-form', component: 'ui.record-form', props: { action: 'save-device', label: 'Save device note' } },
            {
              id: 'device-table',
              component: 'ui.record-table',
              props: {
                query: 'devices',
                fields: 'name,label,lastseen,revoked',
                editForm: 'device-form',
                deleteAction: 'remove-device',
                empty: 'No devices recorded here yet. Device tokens are managed server-side.',
              },
            },
          ]),
        ]),
      },
    ],
    theme: {
      accent: 'teal',
      colorScheme: 'dark',
      useVault: true,
      shell: 'mobile-cards',
      brandIcon: 'wallet',
      dark: {
        ink: '#e9eff2',
        muted: '#a5b3ba',
        background: '#12161a',
        surface: '#20262d',
        line: '#2d3640',
        accent: '#12b5a5',
        accentInk: '#06231f',
        focus: '#2dd4bf',
      },
    },
  };
  parseAppComposition(JSON.stringify(app));
  validateAppComposition(JSON.stringify(app), {
    [WALLET_SMS_TRANSACTIONS]: transactions,
    [WALLET_SMS_MAPPINGS]: mappings,
    [WALLET_SMS_CATEGORIES]: categories,
    [WALLET_SMS_TEMPLATES]: templates,
    [WALLET_SMS_DEVICES]: devices,
    [WALLET_SMS_SETTINGS]: settings,
    ...walletPresets,
  });
  return {
    app,
    files: [
      { path: WALLET_SMS_TRANSACTIONS, text: transactions, preserve: true },
      { path: WALLET_SMS_MAPPINGS, text: mappings, preserve: true },
      { path: WALLET_SMS_CATEGORIES, text: categories, preserve: true },
      { path: WALLET_SMS_TEMPLATES, text: templates, preserve: true },
      { path: WALLET_SMS_DEVICES, text: devices, preserve: true },
      { path: WALLET_SMS_SETTINGS, text: settings, preserve: true },
      ...WALLET_SMS_COMPONENT_PRESETS.map((path) => ({ path, text: walletPresets[path] })),
      { path: WALLET_SMS_APP_PATH, text: JSON.stringify(app, null, 2) },
    ],
  };
}

export function planWalletSmsInstall(existing: ExistingVaultFile[] = []): TemplateOperation[] {
  return planInstall(
    walletSmsStarter(),
    { id: 'wallet-sms', title: 'Wallet SMS', path: WALLET_SMS_APP_PATH },
    existing,
  );
}
