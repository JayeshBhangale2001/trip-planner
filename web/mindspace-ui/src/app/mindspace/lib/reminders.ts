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
}
export interface ReminderView {
  reminder: Reminder;
  occurrences: string[];
  warning: string | null;
  vault: string;
}
export function dueReminders(items: ReminderView[], now = Date.now()): ReminderView[] {
  return items.filter((item) => item.occurrences.some((at) => Date.parse(at) <= now));
}
// Stable positive Android IDs with deterministic collision resolution per schedule batch.
export function notificationIds(keys: string[]): Map<string, number> {
  const used = new Set<number>(),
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
