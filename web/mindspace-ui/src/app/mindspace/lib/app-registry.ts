import { compositionStarter, parseAppComposition } from './app-composition';
import { safeVaultPath } from './database';

export const APPS_PATH = 'Mindspace.apps.json';
export const DEFAULT_APP_PATH = 'Mindspace.app.json';
export interface VaultApp {
  id: string;
  title: string;
  path: string;
  access: 'read' | 'write';
}
export interface AppRegistry {
  version: 1;
  kind: 'mindspace-apps';
  active: string;
  apps: VaultApp[];
}

const safeId = (id: string) => /^[a-z][a-z0-9-]{0,39}$/.test(id);
const appPath = (path: string) =>
  safeVaultPath(path) && path.endsWith('.app.json') && !path.includes('\\') && !path.split('/').includes('..');

export function defaultRegistry(): AppRegistry {
  return {
    version: 1,
    kind: 'mindspace-apps',
    active: 'default',
    apps: [{ id: 'default', title: 'App', path: DEFAULT_APP_PATH, access: 'read' }],
  };
}

export function parseAppRegistry(source: string): AppRegistry {
  if (!source.trim()) return defaultRegistry();
  if (source.length > 100000) throw Error('The app list exceeds 100,000 characters.');
  let raw: AppRegistry;
  try {
    raw = JSON.parse(source) as AppRegistry;
  } catch {
    throw Error('The app list is not valid JSON.');
  }
  if (raw.version !== 1 || raw.kind !== 'mindspace-apps' || !Array.isArray(raw.apps))
    throw Error('Use a version-1 app list.');
  if (!raw.apps.length || raw.apps.length > 12) throw Error('A vault can list 1–12 apps.');
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const app of raw.apps) {
    if (!safeId(app.id) || ids.has(app.id)) throw Error('Each app needs a unique id.');
    if (!app.title?.trim() || app.title.length > 100) throw Error('Each app needs a title.');
    if (!appPath(app.path) || paths.has(app.path)) throw Error('Each app needs its own .app.json path.');
    if (app.access !== 'read' && app.access !== 'write') throw Error('App access is read or write.');
    ids.add(app.id);
    paths.add(app.path);
  }
  if (!ids.has(raw.active)) throw Error('The active app is not in the list.');
  return raw;
}

export function resolveActiveApp(source: string, writable: boolean): VaultApp {
  const registry = parseAppRegistry(source);
  const app = registry.apps.find((item) => item.id === registry.active)!;
  if (app.access === 'write' && !writable) throw Error('This app is limited to people who can edit the vault.');
  return app;
}

export function listVaultApps(source: string) {
  const registry = parseAppRegistry(source);
  return { active: registry.active, apps: registry.apps };
}

export function switchVaultApp(source: string, id: string, writable: boolean) {
  const registry = parseAppRegistry(source);
  const app = registry.apps.find((item) => item.id === id);
  if (!app) throw Error('Choose an app from this vault.');
  if (app.access === 'write' && !writable) throw Error('This app is limited to people who can edit the vault.');
  registry.active = id;
  return JSON.stringify(registry, null, 2);
}

export function addVaultApp(source: string, id: string, title: string) {
  const registry = source.trim() ? parseAppRegistry(source) : defaultRegistry();
  if (registry.apps.some((app) => app.id === id)) throw Error('That app id is already used.');
  if (registry.apps.length >= 12) throw Error('A vault can list 1–12 apps.');
  const path = id === 'default' ? DEFAULT_APP_PATH : `Apps/${id}.app.json`;
  if (registry.apps.some((app) => app.path === path)) throw Error('That app path is already used.');
  const starter = compositionStarter();
  const app = parseAppComposition(starter.files.find((file) => file.path === DEFAULT_APP_PATH)!.text);
  app.title = title;
  registry.apps.push({ id, title, path, access: 'read' });
  return [
    { kind: 'create' as const, path, text: JSON.stringify(app, null, 2) },
    { kind: source.trim() ? ('update' as const) : ('create' as const), path: APPS_PATH, text: JSON.stringify(registry, null, 2) },
  ];
}
