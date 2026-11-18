import { dirname, extname } from './paths';
import { resolveLinkTarget } from './wikilinks';
export interface VaultLinkContext {
  files: readonly string[];
  sourcePath?: string;
  vaultName?: string;
  origin?: string;
}
export interface VaultLink {
  target: string;
  path?: string;
  heading?: string;
  invalid?: boolean;
}
/** Resolve vault-relative Markdown/app URLs without turning external URLs into note names. */
export function resolveVaultLink(raw: string, ctx: VaultLinkContext): VaultLink | null {
  const href = raw.trim();
  if (!href || href.startsWith('#')) return null;
  let target = href;
  let absolute = false;
  if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith('//')) {
    let url: URL;
    try {
      url = new URL(href, ctx.origin);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(url.protocol) || !ctx.origin || url.origin !== ctx.origin) return null;
    target = url.pathname + url.search + url.hash;
    absolute = true;
  }
  const app = /^\/v\/([^/]+)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#(.*))?$/.exec(target);
  let appHeading: string | undefined;
  if (app) {
    if (!ctx.vaultName || decode(app[1]!) !== ctx.vaultName) return null;
    target = '/' + (app[2] ?? '');
    appHeading = app[4] || new URLSearchParams(app[3] ?? '').get('heading') || undefined;
  } else if (absolute) return null;
  if (/^(?:\/api\/|\/mcp(?:\/|$)|\/healthz(?:\?|$))/.test(target)) return null;
  const hash = target.indexOf('#');
  const heading = decode(appHeading ?? (hash >= 0 ? target.slice(hash + 1) : '')) || undefined;
  const filename = decode((hash >= 0 ? target.slice(0, hash) : target).split('?')[0] ?? '');
  if (filename === '/') return { target: '/', path: '/', heading };
  if (
    /^[a-z][\w+.-]*:/i.test(filename) ||
    filename.startsWith('//') ||
    /[\x00-\x1f]/.test(filename)
  )
    return { target: filename, heading, invalid: true };
  const root = filename.startsWith('/');
  const relative = filename.startsWith('./') || filename.startsWith('../');
  const inFolder = normalized(root ? '' : dirname(ctx.sourcePath ?? ''), filename);
  const inRoot = normalized('', filename);
  if (inFolder === null || !filename) return { target: filename, heading, invalid: true };
  const candidates = root ? [inRoot] : relative ? [inFolder] : [inFolder, inRoot];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const path = exact(candidate, ctx.files);
    if (path) return { target: candidate, path, heading };
    if (ctx.files.some((p) => p.startsWith(candidate.replace(/\/$/, '') + '/')))
      return { target: candidate, path: candidate, heading };
  }
  // Bare names retain Obsidian's shortest-path fallback; explicit relative links never jump folders.
  if (!root && !relative) {
    const path = resolveLinkTarget(filename, ctx.files);
    if (path) return { target: filename, path, heading };
  }
  if (
    /\.(?:md|canvas|database\.json)$/i.test(filename) ||
    (!extname(filename) && !filename.includes('/'))
  )
    return { target: inFolder, heading };
  return null;
}
function exact(path: string, files: readonly string[]): string | undefined {
  const lower = path.toLowerCase();
  return (
    files.find((f) => f === path) ??
    files.find((f) => f.toLowerCase() === lower) ??
    (!extname(path) ? files.find((f) => f.toLowerCase() === lower + '.md') : undefined)
  );
}
function normalized(base: string, raw: string): string | null {
  const parts = raw.startsWith('/') ? [] : base.split('/').filter(Boolean);
  for (const part of raw.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
export interface FolderEntry {
  path: string;
  name: string;
  kind: 'file' | 'folder';
}
export function folderEntries(files: readonly string[], folder: string): FolderEntry[] {
  const prefix = folder ? folder.replace(/\/$/, '') + '/' : '',
    entries = new Map<string, FolderEntry>();
  for (const path of files) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length),
      name = rest.split('/')[0];
    if (!name || name.startsWith('.')) continue;
    const kind = rest.includes('/') ? 'folder' : 'file';
    const key = prefix + name;
    const existing = entries.get(key);
    if (!existing || kind === 'folder') entries.set(key, { path: key, name, kind });
  }
  return [...entries.values()].sort((a, b) =>
    a.kind === b.kind
      ? a.name.localeCompare(b.name, undefined, { numeric: true })
      : a.kind === 'folder'
        ? -1
        : 1,
  );
}
