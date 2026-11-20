const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const TEXT_EXT = new Set(['.md', '.canvas', '.txt', '.json', '.css', '.csv', '.html', '.htm', '.excalidraw']);

export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

export function basename(path: string): string {
  const norm = normalizePath(path);
  const index = norm.lastIndexOf('/');
  return index >= 0 ? norm.slice(index + 1) : norm;
}

export function dirname(path: string): string {
  const norm = normalizePath(path);
  const index = norm.lastIndexOf('/');
  return index >= 0 ? norm.slice(0, index) : '';
}

export function extname(path: string): string {
  const base = basename(path);
  const index = base.lastIndexOf('.');
  return index > 0 ? base.slice(index).toLowerCase() : '';
}

export function stem(path: string): string {
  const base = basename(path);
  const index = base.lastIndexOf('.');
  return index > 0 ? base.slice(0, index) : base;
}

export function joinPath(dir: string, name: string): string {
  return normalizePath(dir ? `${dir}/${name}` : name);
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXT.has(extname(path).slice(1));
}

export function isTextPath(path: string): boolean {
  return TEXT_EXT.has(extname(path));
}

export function isHtmlPath(path: string): boolean { return ['.html', '.htm'].includes(extname(path)); }
export function isDrawingPath(path: string): boolean { return extname(path) === '.excalidraw'; }
export function isMapPath(path: string): boolean { return path.endsWith('.mindmap.json'); }

export function isMarkdownPath(path: string): boolean {
  return extname(path) === '.md';
}

export function isCanvasPath(path: string): boolean {
  return extname(path) === '.canvas';
}

export function encodeVaultPath(path: string): string {
  return normalizePath(path)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

export function mimeType(path: string): string {
  switch (extname(path)) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.bmp':
      return 'image/bmp';
    case '.avif':
      return 'image/avif';
    case '.pdf': return 'application/pdf';
    case '.mp3': return 'audio/mpeg';
    case '.wav': return 'audio/wav';
    case '.ogg': return 'audio/ogg';
    case '.m4a': return 'audio/mp4';
    case '.mp4': return 'video/mp4';
    case '.webm': return 'video/webm';
    case '.html': case '.htm': return 'text/html';
    case '.txt': return 'text/plain';
    case '.csv': return 'text/csv';
    case '.excalidraw':
    case '.json':
    case '.canvas':
      return 'application/json';
    case '.css':
      return 'text/css';
    case '.md':
      return 'text/markdown';
    default:
      return 'application/octet-stream';
  }
}

export function comparePaths(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function ensureNotePath(target: string): string {
  const path = normalizePath(target.trim());
  if (!path) return 'Untitled.md';
  if (extname(path)) return path;
  return `${path}.md`;
}
