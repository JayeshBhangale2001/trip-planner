import { parseAppComposition } from './app-composition';
import { STYLE_PATH, resolveAppStyle, resolvePageStyle, type Scheme } from './app-styles';
import { safeVaultPath } from './database';

export const PREVIEW_FRAMES = [
  { id: 'desktop', label: 'Desktop', width: 1280, height: 800 },
  { id: 'phone', label: 'Phone', width: 360, height: 800 },
] as const;

export interface PublicationPreview {
  target: 'app' | 'page';
  path: string;
  title: string;
  scheme: Scheme;
  dependencies: string[];
  styleError: string;
  frames: typeof PREVIEW_FRAMES;
  shared: false;
  readOnly: true;
}

const secret = /"(?:accessToken|refreshToken|password|clientSecret|apiKey)"\s*:/i;

function pagePath(path: string) {
  return safeVaultPath(path) && /\.(?:md|mindpage\.json)$/i.test(path) && !path.includes('\\');
}

export function previewPath(id: string) {
  if (!/^[a-z0-9][a-z0-9-]{7,40}$/.test(id)) throw Error('Choose a preview id of 8–41 letters, numbers, or hyphens.');
  return `Previews/${id}.preview.json`;
}

function dependencies(target: 'app' | 'page', path: string, source: string, files: Record<string, string>, styles?: string) {
  const list = [path];
  if (styles?.trim()) list.push(STYLE_PATH);
  if (target === 'app') {
    const app = parseAppComposition(source);
    for (const query of Object.values(app.queries)) if (!list.includes(query.path)) list.push(query.path);
    for (const file of Object.keys(files))
      if (/\.app-component\.json$/i.test(file) && source.includes(file) && !list.includes(file)) list.push(file);
  }
  return list.sort();
}

export function previewPublication(input: {
  target?: string;
  path?: string;
  source: string;
  styles?: string;
  files?: Record<string, string>;
  hostScheme?: string;
}): PublicationPreview {
  const target = input.target === 'page' ? 'page' : input.target === 'app' ? 'app' : '';
  if (!target) throw Error('Choose an app or a page to preview.');
  const host: Scheme = input.hostScheme === 'dark' ? 'dark' : 'light';
  const files = input.files ?? {};
  const path =
    target === 'app'
      ? typeof input.path === 'string' &&
        input.path.endsWith('.app.json') &&
        !input.path.split('/').includes('..')
        ? input.path
        : 'Mindspace.app.json'
      : String(input.path ?? '');
  if (target === 'page' && !pagePath(path)) throw Error('Page previews apply only to Markdown or native pages.');
  let title = path;
  let scheme: Scheme = host;
  let styleError = '';
  if (target === 'app') {
    const app = parseAppComposition(input.source);
    title = app.title;
    try {
      scheme = resolveAppStyle({ theme: app.theme, vaultSource: input.styles, hostScheme: host }).scheme;
    } catch (e) {
      styleError = (e as Error).message;
    }
  } else {
    title = path.split('/').pop() ?? path;
    try {
      const resolved = resolvePageStyle(input.styles ?? '', path, host);
      scheme = resolved?.scheme ?? host;
    } catch (e) {
      styleError = (e as Error).message;
    }
  }
  return {
    target,
    path,
    title,
    scheme,
    dependencies: dependencies(target, path, input.source, files, input.styles),
    styleError,
    frames: PREVIEW_FRAMES,
    shared: false,
    readOnly: true,
  };
}

export function previewSnapshot(input: {
  id: string;
  now: string;
  share?: boolean;
  target?: string;
  path?: string;
  source: string;
  styles?: string;
  files?: Record<string, string>;
  hostScheme?: string;
}) {
  if (input.share !== true) throw Error('Sharing a preview requires explicit intent.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(input.now))
    throw Error('A preview snapshot needs an explicit UTC time.');
  const preview = previewPublication(input);
  if (preview.styleError) throw Error(preview.styleError);
  const files = input.files ?? {};
  const sources: Record<string, string> = {};
  for (const path of preview.dependencies) {
    const text = path === preview.path ? input.source : path === STYLE_PATH ? input.styles ?? '' : files[path];
    if (typeof text !== 'string') throw Error(`Preview is missing ${path}.`);
    if (secret.test(text)) throw Error('A preview cannot include credentials.');
    sources[path] = text;
  }
  const document = {
    version: 1,
    kind: 'mindspace-preview',
    id: input.id,
    createdAt: input.now,
    target: preview.target,
    path: preview.path,
    title: preview.title,
    scheme: preview.scheme,
    dependencies: preview.dependencies,
    frames: preview.frames,
    sources,
  };
  const text = JSON.stringify(document, null, 2);
  if (text.length > 400000) throw Error('This preview is larger than 400,000 characters.');
  parsePreviewSnapshot(text);
  return text;
}

export interface PreviewSnapshot {
  version: 1;
  kind: 'mindspace-preview';
  id: string;
  createdAt: string;
  target: 'app' | 'page';
  path: string;
  title: string;
  scheme: Scheme;
  dependencies: string[];
  frames: { id: string; label: string; width: number; height: number }[];
  sources: Record<string, string>;
}

export function parsePreviewSnapshot(source: string): PreviewSnapshot {
  if (source.length > 400000) throw Error('This preview is larger than 400,000 characters.');
  if (secret.test(source)) throw Error('A preview cannot include credentials.');
  let raw: PreviewSnapshot;
  try {
    raw = JSON.parse(source) as PreviewSnapshot;
  } catch {
    throw Error('Preview snapshot is not valid JSON.');
  }
  if (raw.version !== 1 || raw.kind !== 'mindspace-preview') throw Error('Use a version-1 preview snapshot.');
  if (!Array.isArray(raw.dependencies) || raw.dependencies.length > 40) throw Error('A preview can list at most 40 files.');
  if (!raw.sources || typeof raw.sources !== 'object') throw Error('A preview snapshot needs its frozen sources.');
  return raw;
}
