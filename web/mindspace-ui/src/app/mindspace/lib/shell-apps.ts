import { FITNESS_FILES } from './fitness-pal';
import { APPS_PATH, listVaultApps } from './app-registry';

export interface ShellApp {
  id: string;
  title: string;
  path: string;
  emoji: string;
}

const EMOJI: Record<string, string> = {
  'fitness-pal': '🥗',
  gym: '💪',
  explore: '🗺️',
  expenses: '💸',
  default: '📄',
};

export function listShellApps(texts: ReadonlyMap<string, string> | { get(path: string): string | undefined }): ShellApp[] {
  const apps: ShellApp[] = [];
  if (texts.get(FITNESS_FILES.diary)) {
    apps.push({ id: 'fitness-pal', title: 'Fitness Pal', path: '', emoji: '🥗' });
  }
  const raw = texts.get(APPS_PATH);
  if (!raw?.trim()) return apps;
  try {
    for (const app of listVaultApps(raw).apps) {
      apps.push({
        id: app.id,
        title: app.title,
        path: app.path,
        emoji: EMOJI[app.id] ?? '📄',
      });
    }
  } catch {
    return apps;
  }
  return apps;
}
