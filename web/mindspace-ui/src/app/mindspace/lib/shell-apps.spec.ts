import { describe, expect, it } from 'vitest';
import { APPS_PATH } from './app-registry';
import { FITNESS_FILES } from './fitness-pal';
import { listShellApps } from './shell-apps';

describe('listShellApps', () => {
  it('lists Fitness Pal on its app page when the diary file exists', () => {
    const texts = new Map<string, string>([[FITNESS_FILES.diary, '{}']]);
    expect(listShellApps(texts)).toEqual([
      { id: 'fitness-pal', title: 'Fitness Pal', path: 'Apps/Fitness Pal.md', emoji: '🥗' },
    ]);
  });

  it('lists registry apps on their app pages and ignores a broken app file', () => {
    const registry = JSON.stringify({
      version: 1,
      kind: 'mindspace-apps',
      active: 'explore',
      apps: [{ id: 'explore', title: 'Explore World', path: 'Apps/Explore.app.json', access: 'read' }],
    });
    expect(listShellApps(new Map([[APPS_PATH, registry]]))).toEqual([
      { id: 'explore', title: 'Explore World', path: 'Apps/Explore World.md', emoji: '🗺️' },
    ]);
    expect(listShellApps(new Map([[APPS_PATH, '{']]))).toEqual([]);
  });

  it('prefers an existing app page over the canonical path', () => {
    const texts = new Map<string, string>([
      [FITNESS_FILES.diary, '{}'],
      ['Food/Fitness Pal.md', '---\nmindspace-app: fitness-pal\n---\n# Mine\n'],
    ]);
    expect(listShellApps(texts)[0]?.path).toBe('Food/Fitness Pal.md');
  });
});
