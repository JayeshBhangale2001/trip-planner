import { describe, expect, it } from 'vitest';
import { dueReminders, notificationIds, localInput, type ReminderView } from './reminders';
describe('reminder delivery', () => {
  it('includes only due occurrences and excludes broken or future schedules', () => {
    const items = [
      { occurrences: ['2026-01-01T09:00Z'] },
      { occurrences: ['2027-01-01T09:00Z'] },
      { occurrences: [] },
    ] as ReminderView[];
    expect(dueReminders(items, Date.parse('2026-11-19T00:00Z'))).toEqual([items[0]]);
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
