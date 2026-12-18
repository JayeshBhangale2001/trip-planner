import { FITNESS_FILES } from './fitness-pal';
import { APPS_PATH, DEFAULT_APP_PATH, listVaultApps } from './app-registry';
import { parseAppManifest } from './diary-app';
import { isCompositionSource } from './app-composition';
import {
  DEFAULT_APP_PAGE_PATH,
  DIARY_APP_ID,
  DIARY_PAGE_PATH,
  FITNESS_PAL_APP_ID,
  FITNESS_PAL_PAGE_PATH,
  canonicalAppPagePath,
  findAppPages,
} from './app-pages';

export interface ShellApp {
  id: string;
  title: string;
  /** Path of the app *page* (a markdown note) that hosts the app. */
  path: string;
  emoji: string;
}

const EMOJI: Record<string, string> = {
  'fitness-pal': '🥗',
  diary: '🥗',
  gym: '💪',
  explore: '🗺️',
  'explore-world': '🗺️',
  'trip-planner': '🧳',
  expenses: '💸',
  default: '📄',
};

export function listShellApps(
  texts: ReadonlyMap<string, string> | { get(path: string): string | undefined },
): ShellApp[] {
  const get = (path: string) => texts.get(path);
  const paths = texts instanceof Map ? [...texts.keys()] : [];
  const pages = findAppPages(get, paths);
  const apps: ShellApp[] = [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();
  const push = (app: ShellApp) => {
    if (seenIds.has(app.id) || seenPaths.has(app.path)) return;
    seenIds.add(app.id);
    seenPaths.add(app.path);
    apps.push(app);
  };

  if (get(FITNESS_FILES.diary)) {
    push({
      id: FITNESS_PAL_APP_ID,
      title: 'Fitness Pal',
      path: pages.get(FITNESS_PAL_APP_ID) ?? FITNESS_PAL_PAGE_PATH,
      emoji: EMOJI[FITNESS_PAL_APP_ID],
    });
  }

  let diaryTitle: string | null = null;
  try {
    diaryTitle = parseAppManifest(get(DEFAULT_APP_PATH) ?? '').title;
  } catch {
    diaryTitle = null;
  }
  if (diaryTitle) {
    push({
      id: DIARY_APP_ID,
      title: diaryTitle,
      path: pages.get(DIARY_APP_ID) ?? DIARY_PAGE_PATH,
      emoji: EMOJI[DIARY_APP_ID],
    });
  }

  const raw = get(APPS_PATH);
  let registryApps: ReturnType<typeof listVaultApps>['apps'] = [];
  if (raw?.trim()) {
    try {
      registryApps = listVaultApps(raw).apps;
    } catch {
      registryApps = [];
    }
  }
  for (const app of registryApps) {
    // The default registry entry points at the diary manifest when the diary
    // app is installed; the synthetic diary entry above already covers it.
    if (diaryTitle && app.path === DEFAULT_APP_PATH) continue;
    push({
      id: app.id,
      title: app.title,
      path:
        pages.get(app.id) ??
        (app.id === 'explore' ? pages.get('explore-world') : undefined) ??
        canonicalAppPagePath(app.id, app.title),
      emoji: EMOJI[app.id] ?? '📄',
    });
  }

  // Vaults with a composition at the default path but no registry file (the
  // generic hub starter) still get a sidebar entry pointing at its app page.
  if (!diaryTitle && !seenIds.has('default')) {
    const source = get(DEFAULT_APP_PATH) ?? '';
    if (isCompositionSource(source)) {
      let title = 'App';
      try {
        const parsed = JSON.parse(source) as { title?: unknown };
        if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title;
      } catch {
        /* keep the generic title */
      }
      push({
        id: 'default',
        title,
        path: pages.get('default') ?? DEFAULT_APP_PAGE_PATH,
        emoji: EMOJI['default'],
      });
    }
  }

  // Any other note carrying app front matter is reachable from the sidebar.
  for (const [id, path] of pages) {
    if (seenIds.has(id) || seenPaths.has(path)) continue;
    push({
      id,
      title: path.split('/').pop()?.replace(/\.md$/i, '') ?? id,
      path,
      emoji: EMOJI[id] ?? '📄',
    });
  }
  return apps;
}
