import { describe, it, expect } from 'vitest';
import { expenseStarter, prepareAppRecord, type AppRecordChange } from './app-records';
import { appActionEffects, parseAppComposition, validateAppComposition } from './app-composition';
import { companionRecordId, prepareAppRecordSequence } from './app-action-sequence';
const now = '2026-11-29T08:00:00Z';
const values = {
  name: 'Lunch',
  date: '2026-11-29',
  amount: 20,
  fee: 2,
  currency: 'INR',
  category: 'Food',
  paid: false,
  notes: 'Exact notes',
};
function fixture(sameFile = false) {
  const s = expenseStarter(),
    app = s.app,
    files = Object.fromEntries(s.files.map((f) => [f.path, f.text])),
    path = app.queries.transactions.path,
    target = sameFile ? path : 'Apps/Expenses/Companions.database.json';
  if (!sameFile) {
    files[target] = files[path];
    app.queries.companions = { path: target, limit: 50 };
  }
  app.actions.companion = {
    kind: 'save-record',
    query: sameFile ? 'transactions' : 'companions',
    fields: [{ property: 'name' }, { property: 'amount' }, { property: 'currency' }],
  };
  const action = app.actions.save;
  if (action.kind !== 'save-record') throw Error('fixture');
  action.steps = [
    {
      id: 'copy',
      action: 'companion',
      values: {
        name: { input: 'name' },
        amount: { input: 'amount' },
        currency: { state: 'currency' },
      },
    },
  ];
  app.actions.clear = { kind: 'set-state', state: 'selected', value: '' };
  app.actions.home = { kind: 'navigate', screen: 'overview' };
  app.actions.finished = { kind: 'sequence', actions: ['clear', 'home'] };
  action.onSuccess = 'finished';
  const change: AppRecordChange = {
    action: 'save',
    id: 'one',
    mode: 'create',
    values,
    state: { currency: 'INR', selected: 'old', page: 0 },
  };
  const revisions = Object.fromEntries(Object.keys(files).map((k) => [k, 4]));
  const run = (c = change) =>
    prepareAppRecordSequence(JSON.stringify(app), files, revisions, c, now);
  return { app, files, path, target, revisions, change, run, action };
}
describe('bounded native action sequences', () => {
  it('namespaces companion identities unambiguously across actions and dotted record IDs', () => {
    expect(companionRecordId('save.a', 'b', 'copy')).not.toBe(
      companionRecordId('save', 'a.b', 'copy'),
    );
    expect(companionRecordId('save', 'one', 'copy')).not.toBe(
      companionRecordId('other', 'one', 'copy'),
    );
  });
  it('prepares primary and companion writes with explicit input/state mappings and effects, without mutating sources', () => {
    const s = fixture(),
      original = JSON.stringify(s.files),
      p = s.run();
    expect(p.operations).toHaveLength(2);
    expect(p.operations.every((o) => o.expectedRevision === 4)).toBe(true);
    expect(JSON.parse(p.operations[1].text).rows[0]).toMatchObject({
      id: '4-save.3-one.copy',
      values: { name: 'Lunch', amount: 20, currency: 'INR' },
    });
    expect(p.effects).toEqual({
      state: { currency: 'INR', selected: '', page: 0 },
      screen: 'overview',
    });
    expect(JSON.stringify(s.files)).toBe(original);
  });
  it('merges same-file steps into one revision-checked operation and stages sequential changes', () => {
    const s = fixture(true),
      p = s.run();
    expect(p.operations).toHaveLength(1);
    expect(JSON.parse(p.operations[0].text).rows.map((r: any) => r.id)).toEqual([
      'one',
      '4-save.3-one.copy',
    ]);
    expect(p.operations[0].expectedRevision).toBe(4);
  });
  it('uses stable companion IDs to update instead of duplicating on primary edits', () => {
    const s = fixture();
    for (const op of s.run().operations) s.files[op.path] = op.text;
    const p = s.run({ ...s.change, mode: 'update', values: { ...values, amount: 50 } });
    expect(JSON.parse(p.operations[1].text).rows).toHaveLength(1);
    expect(JSON.parse(p.operations[1].text).rows[0].values.amount).toBe(50);
  });
  it('supports create-only companion steps without implicit updates or cascades', () => {
    const s = fixture();
    s.action.steps![0].when = 'create';
    for (const op of s.run().operations) s.files[op.path] = op.text;
    expect(s.run({ ...s.change, mode: 'update' }).operations).toHaveLength(1);
  });
  it('binds primary identity into a native relation after staging the new parent', () => {
    const s = fixture(),
      db = JSON.parse(s.files[s.target]);
    db.properties.push({ id: 'parent', name: 'Parent', type: 'relation', database: s.path });
    s.files[s.target] = JSON.stringify(db);
    const target = s.app.actions.companion;
    if (target.kind !== 'save-record') throw Error('fixture');
    target.fields.push({ property: 'parent', query: 'transactions', required: true, maxItems: 1 });
    s.action.steps![0].values.parent = { record: 'relation' };
    expect(JSON.parse(s.run().operations[1].text).rows[0].values.parent).toEqual(['one']);
  });
  it('blocks the single-record prepare path so companion writes cannot be silently skipped', () => {
    const s = fixture();
    expect(() => prepareAppRecord(JSON.stringify(s.app), s.files, 4, s.change, now)).toThrow(
      'prepare_app_record_sequence',
    );
  });
  it('validates later steps before returning any writes or success effects', () => {
    const s = fixture();
    s.action.steps![0].values.amount = { value: -10 };
    const target = s.app.actions.companion;
    if (target.kind === 'save-record') target.fields[1].min = 0;
    const before = JSON.stringify(s.files);
    expect(s.run).toThrow('range');
    expect(JSON.stringify(s.files)).toBe(before);
  });
  it('retains native query scope for an existing companion', () => {
    const s = fixture();
    for (const op of s.run().operations) s.files[op.path] = op.text;
    s.app.queries.companions.filters = [{ property: 'currency', equals: 'USD' }];
    expect(() => s.run({ ...s.change, mode: 'update' })).toThrow('outside');
  });
  it('maps bounded literal arrays and validates the target field type', () => {
    const s = fixture();
    s.action.steps![0].values.amount = { value: [1, 2] };
    expect(s.run).toThrow('number');
  });
  it.each(['unknown', 'save'])('rejects UI sequence reference %s', (ref) => {
    const s = fixture();
    s.app.actions.finished = { kind: 'sequence', actions: [ref] };
    expect(() => parseAppComposition(JSON.stringify(s.app))).toThrow();
  });
  it('rejects UI graph cycles, excessive depth, repeated navigation and steps after navigation', () => {
    for (const actions of [
      ['finished'],
      ['home', 'clear'],
      ['home', 'home'],
      Array(13).fill('clear'),
    ]) {
      const s = fixture();
      s.app.actions.finished = { kind: 'sequence', actions };
      expect(() => parseAppComposition(JSON.stringify(s.app))).toThrow();
    }
    const s = fixture();
    for (let i = 0; i < 5; i++)
      s.app.actions['s' + i] = { kind: 'sequence', actions: [i === 4 ? 'clear' : 's' + (i + 1)] };
    expect(() => parseAppComposition(JSON.stringify(s.app))).toThrow('depth');
  });
  it('plans nested UI changes atomically with page/filter reset semantics', () => {
    const s = fixture();
    s.app.actions.usd = { kind: 'set-state', state: 'currency', value: 'USD' };
    s.app.actions.nested = { kind: 'sequence', actions: ['usd', 'clear'] };
    s.app.actions.finished = { kind: 'sequence', actions: ['nested', 'home'] };
    expect(appActionEffects(s.app, 'finished', { ...s.app.state, page: 5 })).toEqual({
      state: { currency: 'USD', selected: '', page: 0 },
      screen: 'overview',
    });
    expect(s.app.state.currency).toBe('INR');
  });
  it('UI-only planning returns no database operations', () => {
    const s = fixture();
    const plan = s.run({ ...s.change, action: 'finished' });
    expect(plan.operations).toEqual([]);
    expect(plan.effects.screen).toBe('overview');
  });
  it.each(['missing-field', 'bad-input', 'bad-state', 'nested', 'duplicate', 'too-many'])(
    'rejects invalid companion contract: %s',
    (kind) => {
      const s = fixture();
      const step = s.action.steps![0];
      if (kind === 'missing-field') delete step.values.amount;
      if (kind === 'bad-input') step.values.amount = { input: 'unknown' };
      if (kind === 'bad-state') step.values.currency = { state: 'unknown' };
      if (kind === 'nested') s.app.actions.companion = s.action;
      if (kind === 'duplicate') s.action.steps!.push(structuredClone(step));
      if (kind === 'too-many')
        s.action.steps = Array.from({ length: 9 }, (_, i) => ({ ...step, id: 'x' + i }));
      expect(() => validateAppComposition(JSON.stringify(s.app), s.files)).toThrow();
    },
  );
  it('rejects reserved follow-up metadata on unsupported action kinds instead of skipping it', () => {
    const s = fixture();
    (s.app.actions.remove as unknown as Record<string, unknown>)['steps'] = [];
    expect(() => parseAppComposition(JSON.stringify(s.app))).toThrow('only to save-record');
  });
  it('rejects overflowing compound IDs and missing revisions before commit', () => {
    const s = fixture();
    expect(() => s.run({ ...s.change, id: 'x'.repeat(100) })).toThrow('shorter');
    delete s.revisions[s.target];
    expect(s.run).toThrow('revision');
  });
  it('enforces the aggregate UTF-8 command limit', () => {
    const s = fixture();
    const db = JSON.parse(s.files[s.path]);
    for (let i = 0; i < 80; i++)
      db.rows.push({
        id: 'old' + i,
        values: { name: 'Old', notes: 'अ'.repeat(4000) },
        created: now,
        updated: now,
      });
    s.files[s.path] = JSON.stringify(db);
    s.files[s.target] = s.files[s.path];
    expect(s.run).toThrow('1.5 MB');
  });
});

describe('generic invoke-connector actions', () => {
  it('resolves connector payloads from state through appActionEffects', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const effects = appActionEffects(starter.app, 'sync-wallet', {
      selectedId: 'tx-9',
      txPage: 0,
      histPage: 0,
      mapPage: 0,
    });
    expect(effects.connectorCalls).toEqual([
      {
        connector: 'wallet-budgetbakers',
        capability: 'sync-sms-transaction',
        payload: { transactionId: 'tx-9' },
      },
    ]);
  });

  it('prepares an invoke-connector change as effects only, with no vault operations', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const files = Object.fromEntries(starter.files.map((f) => [f.path, f.text]));
    const revisions = Object.fromEntries(Object.keys(files).map((k) => [k, 4]));
    const prepared = prepareAppRecordSequence(
      JSON.stringify(starter.app),
      files,
      revisions,
      {
        action: 'sync-wallet',
        mode: 'create',
        values: {},
        state: { selectedId: 'tx-9', txPage: 0, histPage: 0, mapPage: 0 },
      },
      now,
    );
    expect(prepared.operations).toEqual([]);
    expect(prepared.effects.connectorCalls).toEqual([
      {
        connector: 'wallet-budgetbakers',
        capability: 'sync-sms-transaction',
        payload: { transactionId: 'tx-9' },
      },
    ]);
  });

  it('selects the tapped row then navigates to detail for review-row', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const effects = appActionEffects(
      starter.app,
      'review-row',
      { selectedId: '', txPage: 0, histPage: 0, mapPage: 0, smsDeviceToken: '' },
      { query: 'review', id: 'tx-42', values: { name: 'DMart Avenue', amountminor: 164600 } },
    );
    expect(effects.state.selectedId).toBe('tx-42');
    expect(effects.screen).toBe('detail');
    expect(() =>
      appActionEffects(starter.app, 'review-row', {
        selectedId: '',
        txPage: 0,
        histPage: 0,
        mapPage: 0,
        smsDeviceToken: '',
      }),
    ).toThrow('Row state');
  });

  it('rejects screen badges and recordState that do not resolve', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const files = Object.fromEntries(starter.files.map((f) => [f.path, f.text]));
    const badBadge = JSON.parse(JSON.stringify(starter.app));
    badBadge.screens[0].badge = { query: 'missing', field: 'count' };
    expect(() => validateAppComposition(JSON.stringify(badBadge), files)).toThrow('badge');
    const badState = JSON.parse(JSON.stringify(starter.app));
    const detail = badState.screens.find((s: { id: string }) => s.id === 'detail');
    const form = detail.root.slots.content.find((n: { id: string }) => n.id === 'review-form');
    form.props.recordState = 'missingState';
    expect(() => validateAppComposition(JSON.stringify(badState), files)).toThrow(
      'declared text state',
    );
  });

  it('rejects payload state that the app does not declare', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const broken = JSON.parse(JSON.stringify(starter.app));
    broken.actions['sync-wallet'].payload = { transactionId: { state: 'missingState' } };
    const files = Object.fromEntries(starter.files.map((f) => [f.path, f.text]));
    expect(() => validateAppComposition(JSON.stringify(broken), files)).toThrow(/declared state/);
  });
});

describe('generic invoke-native actions', () => {
  it('resolves native payloads from state through appActionEffects and clears the token after', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const effects = appActionEffects(starter.app, 'configure-sms', {
      selectedId: '',
      txPage: 0,
      histPage: 0,
      mapPage: 0,
      smsDeviceToken: 'msd_testtoken',
    });
    expect(effects.nativeCalls).toEqual([
      {
        plugin: 'sms-sync',
        method: 'configure',
        payload: { deviceToken: 'msd_testtoken', vault: 'Wallet SMS' },
      },
    ]);
    expect(effects.state.smsDeviceToken).toBe('');
    expect(effects.connectorCalls).toBeUndefined();
  });

  it('resolves a literal days payload for the 30-day preview', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const effects = appActionEffects(starter.app, 'preview-sms-import', {
      selectedId: '',
      txPage: 0,
      histPage: 0,
      mapPage: 0,
      smsDeviceToken: '',
    });
    expect(effects.nativeCalls).toEqual([
      { plugin: 'sms-sync', method: 'count-recent', payload: { days: 30 } },
    ]);
  });

  it('prepares an invoke-native change as effects only, with no vault operations', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const files = Object.fromEntries(starter.files.map((f) => [f.path, f.text]));
    const revisions = Object.fromEntries(Object.keys(files).map((k) => [k, 4]));
    const prepared = prepareAppRecordSequence(
      JSON.stringify(starter.app),
      files,
      revisions,
      {
        action: 'configure-sms',
        mode: 'create',
        values: {},
        state: { selectedId: '', txPage: 0, histPage: 0, mapPage: 0, smsDeviceToken: 'msd_testtoken' },
      },
      now,
    );
    expect(prepared.operations).toEqual([]);
    expect(prepared.effects.nativeCalls).toEqual([
      {
        plugin: 'sms-sync',
        method: 'configure',
        payload: { deviceToken: 'msd_testtoken', vault: 'Wallet SMS' },
      },
    ]);
  });

  it('rejects native payload state that the app does not declare', async () => {
    const { walletSmsStarter } = await import('./app-templates');
    const starter = walletSmsStarter();
    const broken = JSON.parse(JSON.stringify(starter.app));
    broken.actions['save-sms-token'].payload = { deviceToken: { state: 'missingState' } };
    const files = Object.fromEntries(starter.files.map((f) => [f.path, f.text]));
    expect(() => validateAppComposition(JSON.stringify(broken), files)).toThrow(/declared state/);
  });
});
