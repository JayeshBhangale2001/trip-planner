import { describe, expect, it } from 'vitest';
import {
  APP_VIEW_FULL, APP_VIEW_QUERY, buildVaultRoute, draftWriteCommand, isFullscreenAppQuery,
  isShellCommand, normalizeOpenRequest, openRequestRoute, parseVaultRoutePaths
} from './shell-contracts';

describe('parseVaultRoutePaths', () => {
  it('parses vault file deep links, including nested paths and the vault root', () => {
    expect(parseVaultRoutePaths(['v', 'Mindspace', 'Notes', 'Day.md'])).toEqual({ vault: 'Mindspace', file: 'Notes/Day.md' });
    expect(parseVaultRoutePaths(['v', 'Mindspace'])).toEqual({ vault: 'Mindspace', file: '' });
  });

  it('rejects non-vault routes', () => {
    expect(parseVaultRoutePaths([])).toBeNull();
    expect(parseVaultRoutePaths(['v'])).toBeNull();
    expect(parseVaultRoutePaths(['settings', 'connections'])).toBeNull();
    expect(parseVaultRoutePaths(['design', 'components'])).toBeNull();
  });
});

describe('buildVaultRoute', () => {
  it('round-trips through parseVaultRoutePaths', () => {
    const built = buildVaultRoute('Mindspace', 'Notes/Day.md', { heading: 'Morning' });
    expect(built.commands).toEqual(['/v', 'Mindspace', 'Notes', 'Day.md']);
    expect(parseVaultRoutePaths(built.commands)).toEqual({ vault: 'Mindspace', file: 'Notes/Day.md' });
    expect(built.queryParams).toEqual({ heading: 'Morning' });
  });

  it('round-trips the full-screen app view flag', () => {
    const built = buildVaultRoute('Mindspace', 'Apps/Fitness Pal.md', { appView: APP_VIEW_FULL });
    expect(built.queryParams).toEqual({ [APP_VIEW_QUERY]: APP_VIEW_FULL });
    expect(isFullscreenAppQuery((n) => built.queryParams[n] ?? null)).toBe(true);
    expect(isFullscreenAppQuery(() => null)).toBe(false);
    expect(buildVaultRoute('Mindspace', 'Apps/Fitness Pal.md').queryParams).toEqual({});
  });

  it('keeps the mobile edit flag and drops empty segments', () => {
    expect(buildVaultRoute('Mindspace', '/Notes//Day.md', { edit: true }).queryParams).toEqual({ edit: '1' });
    expect(buildVaultRoute('Mindspace', '').commands).toEqual(['/v', 'Mindspace']);
    expect(buildVaultRoute('Mindspace').commands).toEqual(['/v', 'Mindspace']);
  });
});

describe('normalizeOpenRequest', () => {
  it('folds palette strings, graph requests and link events into one shape', () => {
    expect(normalizeOpenRequest('Notes/Day.md')).toEqual({ path: 'Notes/Day.md' });
    expect(normalizeOpenRequest({ path: 'Notes/Day.md', newTab: true })).toEqual({ path: 'Notes/Day.md', newTab: true });
    expect(normalizeOpenRequest({ target: 'Day', heading: 'Morning', newTab: true }))
      .toEqual({ path: '', target: 'Day', heading: 'Morning', newTab: true });
    expect(normalizeOpenRequest({ path: 'Notes/Day.md', heading: 'Morning', edit: true }))
      .toEqual({ path: 'Notes/Day.md', heading: 'Morning', edit: true });
  });

  it('builds the same route whichever shell shape produced the request', () => {
    const fromGraph = openRequestRoute(normalizeOpenRequest({ path: 'Notes/Day.md', newTab: true }), 'Mindspace');
    const fromPalette = openRequestRoute(normalizeOpenRequest('Notes/Day.md'), 'Mindspace');
    expect(fromGraph).toEqual(fromPalette);
  });
});

describe('ShellCommand', () => {
  it('guards command shapes crossing a host boundary', () => {
    expect(isShellCommand({ type: 'discard-draft', path: 'Notes/Day.md' })).toBe(true);
    expect(isShellCommand({ type: 'open-file', request: { path: 'Notes/Day.md' } })).toBe(true);
    expect(isShellCommand({ type: 'write-text', path: 'Notes/Day.md', text: 'x', idempotencyKey: 'k1' })).toBe(true);
    expect(isShellCommand({ type: 'write-text', path: 'Notes/Day.md', text: 'x' })).toBe(false);
    expect(isShellCommand({ type: 'unknown', path: 'x' })).toBe(false);
    expect(isShellCommand(null)).toBe(false);
  });

  it('turns a durable draft into its replay command with base revision and key', () => {
    expect(draftWriteCommand({ path: 'A.md', text: 'draft', baseRevision: 7, idempotencyKey: 'key-1' }))
      .toEqual({ type: 'write-text', path: 'A.md', text: 'draft', expectedRevision: 7, idempotencyKey: 'key-1' });
  });
});
