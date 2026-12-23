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
  planWalletSmsInstall,
  walletSmsStarter,
  WALLET_SMS_APP_PATH,
  WALLET_SMS_CATEGORIES,
  WALLET_SMS_DEVICES,
  WALLET_SMS_MAPPINGS,
  WALLET_SMS_SETTINGS,
  WALLET_SMS_TEMPLATES,
  WALLET_SMS_COMPONENT_PRESETS,
  WALLET_SMS_TRANSACTIONS,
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

describe('wallet sms composition template', () => {
  it('builds the five databases with the server property ids', () => {
    const starter = walletSmsStarter();
    expect(starter.app.title).toBe('Wallet SMS');
    expect(starter.app.startScreen).toBe('review');
    expect(starter.app.screens.map((screen) => screen.id)).toEqual([
      'review',
      'detail',
      'history',
      'learn',
      'setup',
    ]);
    const transactions = JSON.parse(
      starter.files.find((file) => file.path === WALLET_SMS_TRANSACTIONS)!.text,
    );
    expect(transactions.properties.map((prop: { id: string }) => prop.id)).toEqual([
      'name',
      'fingerprint',
      'sender',
      'rawbody',
      'receivedat',
      'transactiondate',
      'amountminor',
      'currency',
      'kind',
      'merchant',
      'accountkey',
      'walletaccount',
      'category',
      'status',
      'reasons',
      'templateid',
      'walletrecordid',
      'syncmarker',
      'reference',
    ]);
    const mappings = JSON.parse(
      starter.files.find((file) => file.path === WALLET_SMS_MAPPINGS)!.text,
    );
    expect(
      mappings.properties.find((prop: { id: string }) => prop.id === 'walletaccountname')?.name,
    ).toBe('To Wallet account');
    const templates = JSON.parse(
      starter.files.find((file) => file.path === WALLET_SMS_TEMPLATES)!.text,
    );
    expect(templates.properties.map((prop: { id: string }) => prop.id)).toEqual([
      'name',
      'senderpattern',
      'spec',
      'enabled',
      'hits',
      'origin',
    ]);
    expect(starter.app.actions['sync-wallet']).toMatchObject({
      kind: 'invoke-connector',
      connector: 'wallet-budgetbakers',
      capability: 'sync-sms-transaction',
    });
    expect(starter.app.state).toMatchObject({ smsDeviceToken: '' });
    expect(starter.app.actions['save-sms-token']).toMatchObject({
      kind: 'invoke-native',
      plugin: 'sms-sync',
      method: 'configure',
      payload: { deviceToken: { state: 'smsDeviceToken' }, vault: { value: 'Wallet SMS' } },
    });
    expect(starter.app.actions['configure-sms']).toEqual({
      kind: 'sequence',
      actions: ['save-sms-token', 'clear-sms-token'],
    });
    expect(starter.app.actions['enable-sms']).toMatchObject({
      kind: 'invoke-native',
      plugin: 'sms-sync',
      method: 'enable',
    });
    expect(starter.app.actions['preview-sms-import']).toMatchObject({
      kind: 'invoke-native',
      plugin: 'sms-sync',
      method: 'count-recent',
      payload: { days: { value: 30 } },
    });
    expect(starter.app.actions['import-sms']).toMatchObject({
      kind: 'invoke-native',
      plugin: 'sms-sync',
      method: 'import-recent',
      payload: { days: { value: 30 } },
    });
    expect(starter.app.actions['sync-sms-now']).toMatchObject({
      kind: 'invoke-native',
      plugin: 'sms-sync',
      method: 'sync-now',
    });
    expect(starter.app.actions['disable-sms']).toMatchObject({
      kind: 'invoke-native',
      plugin: 'sms-sync',
      method: 'disable',
    });
    const setup = starter.app.screens.find((screen) => screen.id === 'setup');
    expect(JSON.stringify(setup)).toContain('smsDeviceToken');
    expect(JSON.stringify(setup)).toContain('configure-sms');
  });

  it('builds the approved card screens with rupee amounts and a hidden detail', () => {
    const starter = walletSmsStarter();
    const amount = (JSON.parse(
      starter.files.find((file) => file.path === WALLET_SMS_TRANSACTIONS)!.text,
    ).properties as { id: string; name: string; numberFormat?: string; numberScale?: number }[]).find(
      (prop) => prop.id === 'amountminor',
    );
    expect(amount).toMatchObject({ name: 'Amount', numberFormat: 'rupee', numberScale: 100 });
    const review = starter.app.screens.find((screen) => screen.id === 'review');
    expect(review?.badge).toBeUndefined();
    expect(JSON.stringify(review)).toContain('Review queue');
    expect(JSON.stringify(review)).toContain('Nothing needs review. New transaction SMS will appear here.');
    expect(JSON.stringify(review)).toContain('preset:wallet-review-button');
    expect(JSON.stringify(review)).toContain('preset:wallet-needs-review-metric');
    expect(JSON.stringify(review)).toContain('preset:wallet-synced-metric');
    expect(JSON.stringify(starter.app)).toContain('syncedToday');
    expect(JSON.stringify(starter.app)).toContain('check-setup');
    expect(JSON.stringify(starter.app)).toContain('smsPermission');
    expect(JSON.stringify(starter.app)).toContain('autoSync');
    const reviewButtonPreset = starter.files.find((file) =>
      file.path.endsWith('Review button.app-component.json'),
    );
    expect(reviewButtonPreset?.text).toContain('"action": "review-row"');
    expect(starter.files.map((file) => file.path)).toEqual(
      expect.arrayContaining([...WALLET_SMS_COMPONENT_PRESETS]),
    );
    const detail = starter.app.screens.find((screen) => screen.id === 'detail');
    expect(detail?.hidden).toBe(true);
    expect(JSON.stringify(detail)).toContain('recordState');
    expect(JSON.stringify(detail)).toContain('save-review-detail');
    expect(JSON.stringify(detail)).toContain('Approve and sync');
    expect(JSON.stringify(detail)).toContain('Not a transaction');
    expect(JSON.stringify(detail)).toContain('Original SMS');
    expect(JSON.stringify(detail)).toContain('dismiss-transaction');
    expect(starter.app.actions['ignore-transaction']).toMatchObject({ kind: 'save-record' });
    expect(starter.app.actions['review-row']).toEqual({
      kind: 'sequence',
      actions: ['select-row', 'open-detail'],
    });
    expect(starter.app.actions['select-row']).toMatchObject({
      kind: 'set-state',
      state: 'selectedId',
      value: { row: 'id' },
    });
    expect(starter.app.theme).toMatchObject({ colorScheme: 'dark', shell: 'mobile-cards', brandIcon: 'wallet' });
  });

  it('plans a fresh install with the registry last and preserves existing rows', () => {
    const starter = walletSmsStarter();
    const fresh = planWalletSmsInstall([]);
    expect(fresh.map((op) => op.path)).toEqual([
      WALLET_SMS_TRANSACTIONS,
      WALLET_SMS_MAPPINGS,
      WALLET_SMS_CATEGORIES,
      WALLET_SMS_TEMPLATES,
      WALLET_SMS_DEVICES,
      WALLET_SMS_SETTINGS,
      ...WALLET_SMS_COMPONENT_PRESETS,
      WALLET_SMS_APP_PATH,
      APPS_PATH,
    ]);
    const registry = JSON.parse(fresh.find((op) => op.path === APPS_PATH)!.text);
    expect(registry.active).toBe('wallet-sms');
    expect(registry.apps.map((app: { id: string }) => app.id)).toContain('wallet-sms');

    const transactions = JSON.parse(starter.files[0].text);
    transactions.rows = [
      row('sms-1', { name: 'DMART', fingerprint: 'fp-1', status: 'Review' }),
    ];
    const ops = planWalletSmsInstall([
      { path: WALLET_SMS_TRANSACTIONS, text: JSON.stringify(transactions), revision: 3 },
    ]);
    expect(ops.some((op) => op.path === WALLET_SMS_TRANSACTIONS)).toBe(false);
  });

  it('refuses an incompatible existing Transactions database', () => {
    const starter = walletSmsStarter();
    const transactions = JSON.parse(starter.files[0].text);
    transactions.properties = transactions.properties.filter(
      (prop: { id: string }) => prop.id !== 'amountminor',
    );
    expect(() =>
      planWalletSmsInstall([
        { path: WALLET_SMS_TRANSACTIONS, text: JSON.stringify(transactions), revision: 1 },
      ]),
    ).toThrow(/amountminor/);
  });
});
