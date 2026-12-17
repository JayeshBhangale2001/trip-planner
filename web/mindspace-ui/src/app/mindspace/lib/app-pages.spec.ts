import { describe, expect, it } from 'vitest';
import { appStarter } from './diary-app';
import {
  appPageIdFor,
  appPageSource,
  canonicalAppPagePath,
  resolveAppPage,
  resolveAppPageForPath,
} from './app-pages';

const ctx = (files: Map<string, string>, writable = true) => ({
  get: (path: string) => files.get(path),
  writable,
});

describe('app pages', () => {
  it('round-trips the mindspace-app front matter', () => {
    expect(appPageIdFor(appPageSource('fitness-pal'))).toBe('fitness-pal');
    expect(appPageIdFor('# plain note\n')).toBeNull();
    expect(appPageIdFor('')).toBeNull();
  });

  it('maps known ids to their canonical page paths', () => {
    expect(canonicalAppPagePath('fitness-pal')).toBe('Apps/Fitness Pal.md');
    expect(canonicalAppPagePath('explore')).toBe('Apps/Explore World.md');
    expect(canonicalAppPagePath('explore-world')).toBe('Apps/Explore World.md');
    expect(canonicalAppPagePath('custom', 'My App')).toBe('Apps/My App.md');
  });

  it('resolves fitness-pal and diary pages to their hosts', () => {
    expect(resolveAppPage('fitness-pal', ctx(new Map()))).toMatchObject({ kind: 'fitness-pal' });
    const diary = new Map(appStarter().operations.map((o) => [o.path, o.text] as [string, string]));
    expect(resolveAppPage('diary', ctx(diary))).toMatchObject({ kind: 'diary' });
    expect(resolveAppPage('default', ctx(diary))).toMatchObject({ kind: 'diary' });
  });

  it('resolves a registry app page to its own composition path, not the active one', () => {
    const files = new Map<string, string>([
      [
        'Mindspace.apps.json',
        JSON.stringify({
          version: 1,
          kind: 'mindspace-apps',
          active: 'default',
          apps: [
            { id: 'default', title: 'App', path: 'Mindspace.app.json', access: 'read' },
            { id: 'gym', title: 'Gym', path: 'Apps/Gym.app.json', access: 'read' },
          ],
        }),
      ],
    ]);
    expect(resolveAppPage('gym', ctx(files))).toMatchObject({
      kind: 'composition',
      compositionPath: 'Apps/Gym.app.json',
    });
  });

  it('recognises a canonical app page path even before the page file exists', () => {
    const files = new Map<string, string>();
    expect(resolveAppPageForPath('Apps/Fitness Pal.md', ctx(files))).toMatchObject({
      id: 'fitness-pal',
      kind: 'fitness-pal',
    });
    expect(resolveAppPageForPath('Welcome.md', ctx(files))).toBeNull();
  });
});
