import { describe, expect, it } from 'vitest';
import {
  actionValueJsonFor,
  automationSummary,
  automationTriggerLabel,
  isAutomationWritableType,
  missedPolicyLabel,
  repeatLabel,
  type AutomationRule,
} from './automations';

const rule = (patch: Partial<AutomationRule> = {}): AutomationRule => ({
  id: 'a1',
  vaultId: 'v1',
  subject: 'alice',
  name: 'Daily reset',
  enabled: true,
  revision: 2,
  triggerKind: 'schedule',
  path: 'Plan.md',
  localDateTime: '2026-12-19T09:00',
  timeZone: 'Asia/Kolkata',
  repeat: 'daily',
  offsetMinutes: 0,
  missedPolicy: 'latest',
  actionKind: 'set-property',
  actionPath: 'Places.database.json',
  actionRowId: 'row-a',
  actionPropertyId: 'cost',
  actionValueJson: '99',
  lastProcessedThrough: null,
  lastSeenRevision: 0,
  lastAutomationRevision: 0,
  createdAt: '2026-12-18T00:00:00Z',
  updatedAt: '2026-12-18T00:00:00Z',
  ...patch,
});

describe('automation labels', () => {
  it('explains schedule triggers with timezone, repeat and offset', () => {
    expect(automationTriggerLabel(rule())).toBe('daily · 2026-12-19T09:00 Asia/Kolkata');
    expect(automationTriggerLabel(rule({ offsetMinutes: 60 }))).toContain('60 min early');
    expect(automationTriggerLabel(rule({ triggerKind: 'record-change' }))).toBe('When Plan.md changes');
    expect(repeatLabel('none')).toBe('One time');
    expect(missedPolicyLabel('skip')).toContain('run none');
    expect(missedPolicyLabel('all')).toContain('every missed');
    expect(missedPolicyLabel('latest')).toContain('latest missed');
  });

  it('summarizes the action and paused state without record values beyond the literal', () => {
    expect(automationSummary(rule())).toContain('Set cost to 99 on Places.database.json');
    expect(automationSummary(rule({ enabled: false }))).toContain('(paused)');
    expect(automationSummary(rule({ actionValueJson: '"Done"' }))).toContain('Set cost to Done');
    expect(automationSummary(rule({ actionValueJson: 'null' }))).toContain('Set cost to empty');
  });
});

describe('automation writable types', () => {
  it('allows only simple record properties, matching the server guard', () => {
    for (const type of ['title', 'text', 'number', 'checkbox', 'date', 'select']) expect(isAutomationWritableType(type)).toBe(true);
    for (const type of ['formula', 'relation', 'rollup', 'files', 'document', 'button', 'multi-select', 'status', 'url', '']) {
      expect(isAutomationWritableType(type)).toBe(false);
    }
  });
});

describe('actionValueJsonFor', () => {
  it('validates numbers and checkboxes as typed JSON', () => {
    expect(actionValueJsonFor(' 42 ', 'number')).toEqual({ ok: true, json: '42' });
    expect(actionValueJsonFor('x', 'number').ok).toBe(false);
    expect(actionValueJsonFor('true', 'checkbox')).toEqual({ ok: true, json: 'true' });
    expect(actionValueJsonFor('yes', 'checkbox').ok).toBe(false);
  });

  it('validates dates and select options, and plain text as a string', () => {
    expect(actionValueJsonFor('2026-12-23', 'date')).toEqual({ ok: true, json: '"2026-12-23"' });
    expect(actionValueJsonFor('23/12/2026', 'date').ok).toBe(false);
    expect(actionValueJsonFor('Done', 'select', ['Done', 'Open'])).toEqual({ ok: true, json: '"Done"' });
    expect(actionValueJsonFor('Nope', 'select', ['Done', 'Open']).ok).toBe(false);
    expect(actionValueJsonFor('hello', 'text')).toEqual({ ok: true, json: '"hello"' });
    expect(actionValueJsonFor('hello', 'formula').ok).toBe(false);
  });
});
