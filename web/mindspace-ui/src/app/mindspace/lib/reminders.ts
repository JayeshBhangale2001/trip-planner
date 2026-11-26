export interface ReminderInput {
  path: string;
  title: string;
  localDateTime: string;
  timeZone: string;
  repeat: string;
  property?: string | null;
  rowId?: string | null;
  offsetMinutes: number;
}
export interface Reminder extends ReminderInput {
  id: string;
  revision: number;
  dismissedThrough: string | null;
  enabled: boolean;
}
export interface ReminderView {
  reminder: Reminder;
  occurrences: string[];
  warning: string | null;
  vault: string;
}
export function dueReminders(items: ReminderView[], now = Date.now()): ReminderView[] {
  return items.filter((item) => item.reminder?.enabled !== false && item.occurrences.some((at) => Date.parse(at) <= now));
}
// Stable positive Android IDs with deterministic collision resolution per schedule batch.
export function notificationIds(keys: string[], reserved: number[] = []): Map<string, number> {
  const used = new Set<number>(reserved),
    ids = new Map<string, number>();
  for (const key of [...new Set(keys)].sort()) {
    let id = 2166136261;
    for (const c of key) id = Math.imul(id ^ c.charCodeAt(0), 16777619);
    id = ((id >>> 0) % 2147483646) + 1;
    while (used.has(id)) id = (id % 2147483646) + 1;
    used.add(id);
    ids.set(key, id);
  }
  return ids;
}
export function localInput(date = new Date()): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export interface PendingReminder {
  id: number;
  reminderId: string;
  at: string;
}
export function nativeReminderPlan(
  items: ReminderView[],
  pending: PendingReminder[],
  seen: ReadonlyMap<string, string>,
  now = Date.now(),
  limit = 64,
) {
  const keys = new Set(
    items.flatMap((item) => item.occurrences.map((at) => item.reminder.id + ':' + at)),
  );
  // An inexact Android alarm may be past due and still waiting for the OS. Do not cancel it on refresh.
  const keep = pending.filter(
    (p) => Date.parse(p.at) <= now && keys.has(p.reminderId + ':' + p.at),
  );
  const keptKeys = new Set(keep.map((p) => p.reminderId + ':' + p.at));
  const keepIds = new Set(keep.map((p) => p.id));
  const events = items
    .flatMap((item) =>
      item.occurrences.map((at) => ({ item, at, key: item.reminder.id + ':' + at })),
    )
    .filter(
      (e) =>
        e.item.reminder?.enabled !== false &&
        !keptKeys.has(e.key) &&
        (Date.parse(e.at) > now || seen.get(e.item.reminder.id) !== e.at),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(0, Math.max(0, limit - keep.length));
  return { keep, cancel: pending.filter((p) => !keepIds.has(p.id)), events };
}
