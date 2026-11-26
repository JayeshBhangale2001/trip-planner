import { describe, expect, it } from 'vitest';
import {
  dueReminders,
  nativeReminderPlan,
  notificationIds,
  localInput,
  type ReminderView,
} from './reminders';
describe('reminder delivery', () => {
  it('includes only due occurrences and excludes broken or future schedules', () => {
    const items = [
      { occurrences: ['2026-01-01T09:00Z'] },
      { occurrences: ['2027-01-01T09:00Z'] },
      { occurrences: [] },
    ] as ReminderView[];
    expect(dueReminders(items, Date.parse('2026-11-19T00:00Z'))).toEqual([items[0]]);
    const paused = { reminder: { enabled: false }, occurrences: ['2026-01-01T09:00Z'] } as ReminderView;
    expect(dueReminders([paused], Date.parse('2026-11-19T00:00Z'))).toEqual([]);
  });
  it('creates stable positive Android IDs independent of schedule order', () => {
    const a = notificationIds(['one:2026', 'two:2026', 'one:2027']);
    expect(a).toEqual(notificationIds(['one:2027', 'one:2026', 'two:2026']));
    expect(new Set(a.values()).size).toBe(3);
    for (const id of a.values()) {
      expect(id).toBeGreaterThan(0);
      expect(id).toBeLessThan(2147483647);
    }
  });
  it('produces a datetime-local input value without losing local hours', () => {
    const date = new Date(2026, 10, 19, 9, 30);
    expect(localInput(date)).toBe('2026-11-19T09:30');
  });
});

describe('Android alarm reconciliation', () => {
  const now = Date.parse('2026-11-19T10:00Z'),
    past = '2026-11-19T09:00Z',
    future = '2026-11-20T09:00Z';
  const item = (id = 'r', occurrences = [past, future]) =>
    ({ reminder: { id }, occurrences }) as ReminderView;
  it('preserves a battery-delayed due alarm instead of canceling it', () => {
    const plan = nativeReminderPlan(
      [item()],
      [{ id: 1, reminderId: 'r', at: past }],
      new Map(),
      now,
    );
    expect(plan.keep.map((p) => p.id)).toEqual([1]);
    expect(plan.cancel).toEqual([]);
    expect(plan.events.map((e) => e.at)).toEqual([future]);
  });
  it('catches up once, then suppresses already delivered occurrences', () => {
    expect(nativeReminderPlan([item()], [], new Map(), now).events.map((e) => e.at)).toEqual([
      past,
      future,
    ]);
    expect(
      nativeReminderPlan([item()], [], new Map([['r', past]]), now).events.map((e) => e.at),
    ).toEqual([future]);
  });
  it('cancels alarms after deletion, read, date changes or logout', () => {
    const pending = [{ id: 1, reminderId: 'r', at: past }];
    for (const items of [[], [item('r', [future])], [item('other')]]) {
      expect(nativeReminderPlan(items, pending, new Map(), now).cancel).toEqual(pending);
    }
  });
  it('replaces future alarms and respects a shared 64-event device budget', () => {
    const items = Array.from({ length: 100 }, (_, i) => item('r' + i, [future]));
    const plan = nativeReminderPlan(
      items,
      [{ id: 1, reminderId: 'r0', at: future }],
      new Map(),
      now,
    );
    expect(plan.events).toHaveLength(64);
    expect(plan.cancel.map((p) => p.id)).toEqual([1]);
    const kept = nativeReminderPlan(
      [item(), ...items],
      [{ id: 1, reminderId: 'r', at: past }],
      new Map(),
      now,
    );
    expect(kept.events).toHaveLength(63);
    expect(kept.keep).toHaveLength(1);
  });
});

it('does not reuse IDs reserved for battery-delayed pending alarms', () => {
  const id = notificationIds(['test']).get('test')!;
  expect(notificationIds(['test'], [id]).get('test')).not.toBe(id);
});
