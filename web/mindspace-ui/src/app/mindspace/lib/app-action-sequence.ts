import { appActionEffects, appState, validateAppComposition } from './app-composition';
import { prepareAppRecord, type AppRecordChange } from './app-records';
import { parseDatabase } from './database';
import type { FormulaValue } from './formula';
import type { AppFileInfo } from './app-file-policy';
/** Length-prefixed namespace avoids collisions between actions and dotted native IDs. */
export function companionRecordId(action: string, id: string, step: string): string {
  const result = action.length + '-' + action + '.' + id.length + '-' + id + '.' + step;
  if (result.length > 100)
    throw Error('Use shorter action, record or step IDs (combined companion ID limit 100).');
  return result;
}
/** Prepare only. All database operations are committed together by the existing command service. */
export function prepareAppRecordSequence(
  source: string,
  files: Record<string, string>,
  revisions: Record<string, number>,
  change: AppRecordChange,
  now: string,
  assets: AppFileInfo[] = [],
) {
  const app = validateAppComposition(source, files),
    action = app.actions[change.action];
  if (!action) throw Error('Unknown app action.');
  const state = appState(app, change.state);
  if (['sequence', 'navigate', 'set-state', 'invoke-connector', 'invoke-native'].includes(action.kind))
    return { operations: [], effects: appActionEffects(app, change.action, state) };
  const staged = { ...files },
    operations = new Map<string, ReturnType<typeof prepareAppRecord>>();
  const prepare = (input: AppRecordChange) => {
    const definition = app.actions[input.action];
    if (definition.kind !== 'save-record' && definition.kind !== 'delete-record')
      throw Error('Record action required.');
    const path = app.queries[definition.query].path,
      revision = revisions[path];
    const op = prepareAppRecord(source, staged, revision, { ...input, state }, now, assets, true);
    staged[path] = op.text;
    operations.set(path, op);
    return op;
  };
  const primary = prepare(change);
  if (action.kind === 'save-record' && action.steps?.length) {
    const input = parseDatabase(primary.text).rows.find((r) => r.id === change.id)!.values;
    for (const step of action.steps) {
      if (step.when === 'create' && change.mode !== 'create') continue;
      const target = app.actions[step.action];
      if (target.kind !== 'save-record') throw Error('Companion save action required.');
      const id = companionRecordId(change.action, change.id, step.id);
      const path = app.queries[target.query].path,
        exists = parseDatabase(staged[path]).rows.some((r) => r.id === id);
      const values: Record<string, FormulaValue> = Object.fromEntries(
        Object.entries(step.values).map(([property, b]) => [
          property,
          'input' in b
            ? input[b.input]
            : 'state' in b
              ? state[b.state]
              : 'record' in b
                ? b.record === 'id'
                  ? change.id
                  : [change.id]
                : b.value,
        ]),
      );
      prepare({ action: step.action, id, mode: exists ? 'update' : 'create', values, state });
    }
  }
  let bytes = 0;
  for (const op of operations.values())
    for (const char of op.text) {
      const cp = char.codePointAt(0)!;
      bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    }
  if (bytes > 1500000) throw Error('Combined sequence exceeds the 1.5 MB command limit.');
  const effects =
    action.kind === 'save-record' && action.onSuccess
      ? appActionEffects(app, action.onSuccess, state)
      : { state };
  return { operations: [...operations.values()], effects };
}
