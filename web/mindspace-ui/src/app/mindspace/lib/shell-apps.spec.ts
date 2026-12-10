import { describe, expect, it } from 'vitest';
import { APPS_PATH } from './app-registry';
import { FITNESS_FILES } from './fitness-pal';
import { listShellApps } from './shell-apps';

describe('listShellApps', () => {
  it('lists Fitness Pal when the diary file exists', () => {
    const texts = new Map<string, string>([[FITNESS_FILES.diary, '{}']]);
    expect(listShellApps(texts)).toEqual([
      { id: 'fitness-pal', title: 'Fitness Pal', path: '', emoji: '🥗' },
    ]);
  });

  it('lists registry apps and ignores a broken app file', () => {
    const registry = JSON.stringify({
      version: 1,
      kind: 'mindspace-apps',
      active: 'explore',
      apps: [{ id: 'explore', title: 'Explore World', path: 'Apps/Explore.app.json', access: 'read' }],
    });
    expect(listShellApps(new Map([[APPS_PATH, registry]])).map((app) => app.title)).toEqual(['Explore World']);
    expect(listShellApps(new Map([[APPS_PATH, '{']]))).toEqual([]);
  });
});