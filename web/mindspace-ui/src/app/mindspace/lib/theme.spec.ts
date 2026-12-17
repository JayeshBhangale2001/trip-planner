import { describe, expect, it } from 'vitest';
import {
  parseThemeChoice,
  readThemeChoice,
  resolveTheme,
  storeThemeChoice,
  systemPrefersDark,
} from './theme';

describe('parseThemeChoice', () => {
  it('keeps stored light, dark, and system choices', () => {
    expect(parseThemeChoice('light')).toBe('light');
    expect(parseThemeChoice('dark')).toBe('dark');
    expect(parseThemeChoice('system')).toBe('system');
  });

  it('defaults missing or unknown values to system', () => {
    expect(parseThemeChoice(null)).toBe('system');
    expect(parseThemeChoice(undefined)).toBe('system');
    expect(parseThemeChoice('')).toBe('system');
    expect(parseThemeChoice('auto')).toBe('system');
  });
});

describe('resolveTheme', () => {
  it('follows the OS preference only for the system choice', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('keeps an explicit choice regardless of the OS preference', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('storage helpers without a DOM', () => {
  it('fall back to system instead of throwing', () => {
    expect(systemPrefersDark()).toBe(false);
    expect(readThemeChoice()).toBe('system');
    expect(() => storeThemeChoice('dark')).not.toThrow();
  });
});
