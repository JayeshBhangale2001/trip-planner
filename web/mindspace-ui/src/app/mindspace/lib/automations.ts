export type AutomationTriggerKind = 'schedule' | 'record-change';
export type MissedPolicy = 'latest' | 'skip' | 'all';
export type AutomationRunStatus = 'pending' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';

export interface AutomationInput {
  name: string;
  triggerKind: AutomationTriggerKind;
  path: string;
  localDateTime: string;
  timeZone: string;
  repeat: string;
  offsetMinutes: number;
  missedPolicy: MissedPolicy;
  actionKind: string;
  actionPath: string;
  actionRowId: string;
  actionPropertyId: string;
  actionValueJson: string;
}

export interface AutomationRule extends AutomationInput {
  id: string;
  vaultId: string;
  subject: string;
  enabled: boolean;
  revision: number;
  lastProcessedThrough: string | null;
  lastSeenRevision: number;
  lastAutomationRevision: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationView {
  rule: AutomationRule;
  nextOccurrences: string[];
  warning: string | null;
}

export interface AutomationRun {
  id: string;
  ruleId: string;
  vaultId: string;
  subject: string;
  occurrence: string;
  status: AutomationRunStatus | string;
  attempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
  commandKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export const AUTOMATION_REPEATS = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;
export const MISSED_POLICIES: MissedPolicy[] = ['latest', 'skip', 'all'];

/** Property types an automation may write. Calculated/formula, relation, file, rich and button are rejected server-side too. */
export function isAutomationWritableType(type: string | null | undefined): boolean {
  return type === 'title' || type === 'text' || type === 'number' || type === 'checkbox' || type === 'date' || type === 'select';
}

export function repeatLabel(repeat: string): string {
  return repeat === 'none' ? 'One time' : repeat;
}

export function missedPolicyLabel(policy: string): string {
  if (policy === 'skip') return 'Record missed runs, run none';
  if (policy === 'all') return 'Run every missed occurrence';
  return 'Run only the latest missed occurrence';
}

export function automationTriggerLabel(rule: AutomationRule): string {
  if (rule.triggerKind === 'record-change') return `When ${rule.path} changes`;
  const offset = rule.offsetMinutes ? ` (${rule.offsetMinutes > 0 ? `${rule.offsetMinutes} min early` : `${-rule.offsetMinutes} min late`})` : '';
  return `${repeatLabel(rule.repeat)} · ${rule.localDateTime} ${rule.timeZone}${offset}`;
}

export function automationActionLabel(rule: AutomationRule): string {
  let shown = rule.actionValueJson;
  try {
    const value = JSON.parse(rule.actionValueJson) as unknown;
    shown = value === null ? 'empty' : typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    shown = rule.actionValueJson;
  }
  return `Set ${rule.actionPropertyId} to ${shown} on ${rule.actionPath}`;
}

export function automationSummary(rule: AutomationRule): string {
  return `${rule.name} — ${automationTriggerLabel(rule)} · ${automationActionLabel(rule)}${rule.enabled ? '' : ' (paused)'}`;
}

/**
 * Validate the literal value a user typed for a property type and return the JSON to send.
 * The server re-validates the same rules at save and at execution time.
 */
export function actionValueJsonFor(raw: string, propertyType: string, selectOptions: string[] = []): { ok: true; json: string } | { ok: false; error: string } {
  const text = raw.trim();
  if (propertyType === 'number') {
    if (!text) return { ok: false, error: 'Enter a number for the automation value.' };
    const value = Number(text);
    if (!Number.isFinite(value)) return { ok: false, error: 'The automation value must be a number.' };
    return { ok: true, json: JSON.stringify(value) };
  }
  if (propertyType === 'checkbox') {
    if (text === 'true' || text === 'false') return { ok: true, json: text };
    return { ok: false, error: 'Use true or false for a checkbox value.' };
  }
  if (propertyType === 'date') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text))) return { ok: true, json: JSON.stringify(text) };
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(text) && !Number.isNaN(Date.parse(text))) return { ok: true, json: JSON.stringify(text) };
    return { ok: false, error: 'Enter a date as YYYY-MM-DD for the automation value.' };
  }
  if (propertyType === 'select') {
    if (!text) return { ok: false, error: 'Enter a value for the automation value.' };
    if (selectOptions.length > 0 && !selectOptions.includes(text)) return { ok: false, error: 'Choose one of the select property options.' };
    return { ok: true, json: JSON.stringify(text) };
  }
  if (isAutomationWritableType(propertyType)) {
    return { ok: true, json: JSON.stringify(text) };
  }
  return { ok: false, error: 'This property type cannot be written by automations.' };
}

export function displayActionValue(json: string): string {
  try {
    const value = JSON.parse(json) as unknown;
    if (value === null) return 'empty';
    return typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    return json;
  }
}
