import { parseFrontmatter } from './frontmatter';
import { APPS_PATH, listVaultApps, resolveActiveApp, type VaultApp } from './app-registry';
import { isCompositionSource } from './app-composition';
import { APP_PATH, parseAppManifest } from './diary-app';

export const FITNESS_PAL_APP_ID = 'fitness-pal';
export const DIARY_APP_ID = 'diary';
export const TRIP_PLANNER_APP_ID = 'trip-planner';
export const EXPLORE_WORLD_APP_ID = 'explore-world';

export const FITNESS_PAL_PAGE_PATH = 'Apps/Fitness Pal.md';
export const DIARY_PAGE_PATH = 'Apps/Fitness Diary.md';
export const TRIP_PLANNER_PAGE_PATH = 'Apps/Trip Planner.md';
export const EXPLORE_WORLD_PAGE_PATH = 'Apps/Explore World.md';
export const GYM_PAGE_PATH = 'Apps/Gym.md';
export const EXPENSES_PAGE_PATH = 'Apps/Expenses.md';
export const WALLET_SMS_PAGE_PATH = 'Apps/Wallet Sms.md';
export const DEFAULT_APP_PAGE_PATH = 'Apps/Personal Hub.md';

export type AppPageKind = 'fitness-pal' | 'diary' | 'composition';

export interface ResolvedAppPage {
  /** The exact front-matter id (or the id implied by a canonical path). */
  id: string;
  kind: AppPageKind;
  /** `.app.json` path for composition pages. */
  compositionPath?: string;
  /** Display title derived from the page path. */
  title: string;
}

export interface AppPageContext {
  get(path: string): string | undefined;
  writable: boolean;
}

const KNOWN_PATHS: Record<string, string> = {
  [FITNESS_PAL_PAGE_PATH]: FITNESS_PAL_APP_ID,
  [DIARY_PAGE_PATH]: DIARY_APP_ID,
  [TRIP_PLANNER_PAGE_PATH]: TRIP_PLANNER_APP_ID,
  [EXPLORE_WORLD_PAGE_PATH]: EXPLORE_WORLD_APP_ID,
  [GYM_PAGE_PATH]: 'gym',
  [EXPENSES_PAGE_PATH]: 'expenses',
  [WALLET_SMS_PAGE_PATH]: 'wallet-sms',
  [DEFAULT_APP_PAGE_PATH]: 'default',
};

export function appPageIdFor(source: string): string | null {
  if (!source) return null;
  try {
    const value = parseFrontmatter(source).data['mindspace-app'];
    if (typeof value !== 'string') return null;
    const id = value.trim();
    return id ? id : null;
  } catch {
    return null;
  }
}

export function appPageSource(id: string, body = ''): string {
  const text = body.trim() ? body.replace(/^\n+/, '\n') : '';
  return `---\nmindspace-app: ${id}\n---\n${text}`;
}

function sanitizeTitle(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function canonicalAppPagePath(id: string, title?: string): string {
  switch (id) {
    case FITNESS_PAL_APP_ID:
      return FITNESS_PAL_PAGE_PATH;
    case DIARY_APP_ID:
      return DIARY_PAGE_PATH;
    case TRIP_PLANNER_APP_ID:
      return TRIP_PLANNER_PAGE_PATH;
    case EXPLORE_WORLD_APP_ID:
    case 'explore':
      return EXPLORE_WORLD_PAGE_PATH;
    case 'gym':
      return GYM_PAGE_PATH;
    case 'expenses':
      return EXPENSES_PAGE_PATH;
    case 'wallet-sms':
      return WALLET_SMS_PAGE_PATH;
    case 'default':
      return DEFAULT_APP_PAGE_PATH;
    default: {
      const clean = title ? sanitizeTitle(title) : '';
      return clean ? `Apps/${clean}.md` : `Apps/${id}.md`;
    }
  }
}

/** Map of app id -> page path for every markdown file carrying app front matter. */
export function findAppPages(
  get: (path: string) => string | undefined,
  paths: Iterable<string>,
): Map<string, string> {
  const pages = new Map<string, string>();
  for (const path of paths) {
    if (!path.toLowerCase().endsWith('.md')) continue;
    const id = appPageIdFor(get(path) ?? '');
    if (id && !pages.has(id)) pages.set(id, path);
  }
  return pages;
}

function diaryManifest(get: AppPageContext['get']) {
  try {
    return parseAppManifest(get(APP_PATH) ?? '');
  } catch {
    return null;
  }
}

function compositionForId(
  id: string,
  ctx: AppPageContext,
): { path: string; title: string } {
  const registryId = id === EXPLORE_WORLD_APP_ID ? 'explore' : id;
  try {
    const { apps } = listVaultApps(ctx.get(APPS_PATH) ?? '');
    const found: VaultApp | undefined = apps.find((app) => app.id === registryId);
    if (found) {
      if (found.access === 'write' && !ctx.writable)
        throw Error('This app is limited to people who can edit the vault.');
      return { path: found.path, title: found.title };
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('limited to people')) throw e;
    /* fall through to the active/default app */
  }
  const active = resolveActiveApp(ctx.get(APPS_PATH) ?? '', ctx.writable);
  return { path: active.path, title: active.title };
}

export function resolveAppPage(id: string, ctx: AppPageContext, pagePath = ''): ResolvedAppPage {
  const title =
    pagePath.split('/').pop()?.replace(/\.md$/i, '') || canonicalAppPagePath(id).split('/').pop()!.replace(/\.md$/i, '');
  if (id === FITNESS_PAL_APP_ID) return { id, kind: 'fitness-pal', title };
  if (id === DIARY_APP_ID) return { id, kind: 'diary', title };
  if (id === TRIP_PLANNER_APP_ID) {
    // The trip-planner page mounts whichever app host the vault already has;
    // it never creates a second trip data model (NOTION-UI N6).
    let activePath = '';
    try {
      activePath = resolveActiveApp(ctx.get(APPS_PATH) ?? '', ctx.writable).path;
    } catch {
      activePath = '';
    }
    if (activePath && isCompositionSource(ctx.get(activePath) ?? ''))
      return { id, kind: 'composition', compositionPath: activePath, title };
    if (diaryManifest(ctx.get)) return { id, kind: 'diary', title };
    const fallback = compositionForId('default', ctx);
    return { id, kind: 'composition', compositionPath: fallback.path, title };
  }
  if (id === 'default' && diaryManifest(ctx.get)) return { id, kind: 'diary', title };
  const composition = compositionForId(id, ctx);
  return { id, kind: 'composition', compositionPath: composition.path, title };
}

/**
 * Resolve the app hosted by a note path, or null when the note is not an app
 * page. A note is an app page when its front matter carries `mindspace-app`,
 * or when it sits at the canonical page path of an installed app (so vaults
 * installed before N6 still open their apps from the sidebar).
 */
export function resolveAppPageForPath(path: string, ctx: AppPageContext): ResolvedAppPage | null {
  const source = ctx.get(path) ?? '';
  const id = appPageIdFor(source) ?? KNOWN_PATHS[path];
  if (!id) return null;
  try {
    return resolveAppPage(id, ctx, path);
  } catch {
    return null;
  }
}
